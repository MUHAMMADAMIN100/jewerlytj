import {
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { SmsMessage, SmsStatus as DbSmsStatus } from '@prisma/client';
import {
  SocketEvent,
  buildSmsReceiptText,
  buildSmsTestText,
  type SmsMessageDto,
  type SmsStatus,
  type SmsStatusDto,
  type SmsTargetInput,
  type UpdateSmsSettingsInput,
} from '@chrono/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { SettingsService } from '../settings/settings.service';
import { PayomClient, PayomError } from './payom.client';

/** Сообщение в ответе payom: идентификатор и где оно сейчас. */
interface PayomMessage {
  id?: string;
  deliveryStatus?: string;
  deliveryStatusLabel?: string | null;
}

/** Статусы доставки payom, после которых смс уже не дойдёт. */
const UNDELIVERED: Record<string, string> = {
  UNDELIVERABLE: 'номер недоступен',
  REJECTED: 'оператор отклонил смс',
  EXPIRED: 'истёк срок доставки',
  DELETED: 'смс отменено',
  REVOKED: 'смс отменено',
};

/**
 * Как часто уточнять доставку, пока есть смс в пути. SMS_POLL_MS ускоряет
 * опрос для проверок на тестовой замене payom.
 */
const DEFAULT_POLL_INTERVAL_MS = 60_000;
/** Смс старше суток больше не уточняются: payom их уже не доставит. */
const POLL_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Уведомление payom о доставке. Формат не описан в документации, поэтому
 * разбирается терпимо: идентификатор и статус ищутся под разными именами, в
 * том числе внутри вложенного сообщения.
 */
export function parseDeliveryNotice(
  body: unknown,
): { id: string; status: string | undefined } | null {
  if (!body || typeof body !== 'object') return null;
  const root = body as Record<string, unknown>;
  const nested = [root.message, root.data].find(
    (value): value is Record<string, unknown> => Boolean(value) && typeof value === 'object',
  );
  const source = nested ?? root;
  const text = (value: unknown) =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined;

  const iri = text(source['@id']);
  const id =
    text(source.id) ??
    text(source.messageId) ??
    text(source.message_id) ??
    (iri ? iri.split('/').pop() : undefined);
  if (!id) return null;
  const status = text(source.deliveryStatus) ?? text(source.delivery_status) ?? text(source.status);
  return { id, status: status?.toUpperCase() };
}

/** Статус payom — в наш: в пути, дошло или не дошло. */
function mapDelivery(status: string | undefined): { status: SmsStatus; error: string | null } {
  if (status === 'DELIVERED') return { status: 'DELIVERED', error: null };
  if (status && UNDELIVERED[status]) {
    return { status: 'FAILED', error: `Не доставлено: ${UNDELIVERED[status]}` };
  }
  return { status: 'SENT', error: null };
}

/**
 * Смс-чеки через payom.tj.
 *
 * Отправка идёт после того, как чек уже записан, и никогда не мешает
 * продаже: не ушло — в чеке видно почему, а деньги и склад уже в порядке.
 * Доставку payom сообщает не сразу, поэтому, пока есть смс в пути, сервис
 * раз в минуту уточняет их статусы.
 */
@Injectable()
export class SmsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SmsService.name);
  private pollTimer: NodeJS.Timeout | null = null;
  private polling = false;
  /**
   * payom не отдаёт список сообщений клиентскому токену. Тогда опрос
   * бесполезен и выключается до перезапуска: доставку сообщит уведомление.
   */
  private pollUnavailable = false;
  private readonly pollInterval: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly settings: SettingsService,
    private readonly payom: PayomClient,
    private readonly config: ConfigService,
  ) {
    this.pollInterval = Number(config.get<string>('SMS_POLL_MS')) || DEFAULT_POLL_INTERVAL_MS;
  }

  /**
   * Секрет в адресе уведомлений о доставке. Выводится из токена payom: адрес
   * знает только payom, а подделать статус чужой смс, не зная токена, нельзя.
   */
  webhookKey(): string | null {
    const token = this.config.get<string>('PAYOM_TOKEN')?.trim();
    if (!token) return null;
    return createHmac('sha256', token).update('payom-delivery-webhook').digest('hex').slice(0, 40);
  }

  /**
   * Куда payom присылает статус доставки: публичный адрес сервера.
   * PUBLIC_API_URL задаётся явно, на Railway берётся его собственный домен.
   */
  private webhookUrl(): string | null {
    const key = this.webhookKey();
    const explicit = this.config.get<string>('PUBLIC_API_URL')?.trim().replace(/\/+$/, '');
    const railway = this.config.get<string>('RAILWAY_PUBLIC_DOMAIN')?.trim();
    const base = explicit || (railway ? `https://${railway}` : null);
    return key && base ? `${base}/api/sms/webhook/${key}` : null;
  }

  onModuleInit(): void {
    // После перезапуска сервера в пути могли остаться смс — их доставку
    // уточняет первый же опрос.
    this.schedulePoll(Math.min(15_000, this.pollInterval));
  }

  onModuleDestroy(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  toDto(message: SmsMessage & { sale?: { number: number } | null }): SmsMessageDto {
    return {
      id: message.id,
      phone: message.phone,
      text: message.text,
      status: message.status as SmsStatus,
      error: message.error,
      saleNumber: message.sale?.number ?? null,
      createdAt: message.createdAt.toISOString(),
    };
  }

  /** Почему смс сейчас не уйдёт, или null — всё готово. */
  private async notReadyReason(): Promise<{ reason: string | null; senderName: string | null }> {
    const sms = await this.settings.getSms();
    if (!this.settings.smsConfigured()) {
      return { reason: 'Смс не подключены: нет токена payom', senderName: null };
    }
    if (!sms.enabled) return { reason: 'Смс-чеки выключены в настройках', senderName: null };
    if (!sms.senderName) return { reason: 'Не указано имя отправителя', senderName: null };
    return { reason: null, senderName: sms.senderName };
  }

  /**
   * Смс-чек после продажи. Запись о смс появляется сразу, а сама отправка
   * идёт в фоне: ответ кассе не ждёт payom.
   */
  async queueReceipt(
    sale: { id: string; number: number; total: number },
    target: SmsTargetInput,
  ): Promise<void> {
    const { storeName } = await this.settings.get();
    const message = await this.prisma.smsMessage.create({
      data: {
        saleId: sale.id,
        phone: target.phone,
        lang: target.lang,
        text: buildSmsReceiptText({
          storeName,
          number: sale.number,
          total: sale.total,
          lang: target.lang,
        }),
      },
    });

    const { reason, senderName } = await this.notReadyReason();
    if (reason || !senderName) {
      await this.finish(message, { status: 'FAILED', error: reason ?? 'Смс не отправлено' });
      return;
    }

    void this.dispatch(message, senderName).catch((error: unknown) => {
      this.logger.error(`Смс ${message.id} не отправлено: ${String(error)}`);
    });
  }

  /** Отправляет смс и записывает, что ответил payom. */
  private async dispatch(message: SmsMessage, senderName: string): Promise<SmsMessage> {
    try {
      const webhookUrl = this.webhookUrl();
      const sent = await this.payom.request<PayomMessage | null>('/api/message', {
        method: 'POST',
        body: {
          telephone: message.phone,
          text: message.text,
          senderName,
          type: 'SMS',
          ...(webhookUrl ? { webhookUrl } : {}),
        },
      });
      const delivery = mapDelivery(sent?.deliveryStatus);
      const updated = await this.finish(message, {
        ...delivery,
        providerId: sent?.id ?? null,
        providerStatus: sent?.deliveryStatus ?? null,
        sentAt: new Date(),
      });
      if (delivery.status === 'SENT') this.schedulePoll(this.pollInterval);
      return updated;
    } catch (error) {
      const text = error instanceof PayomError ? error.message : 'Смс не отправлено';
      this.logger.warn(`Смс ${message.id}: ${text}`);
      return this.finish(message, { status: 'FAILED', error: text });
    }
  }

  /** Записывает итог и сообщает кассам: чек в истории покажет статус смс. */
  private async finish(
    message: SmsMessage,
    data: {
      status: SmsStatus;
      error: string | null;
      providerId?: string | null;
      providerStatus?: string | null;
      sentAt?: Date;
    },
  ): Promise<SmsMessage> {
    const updated = await this.prisma.smsMessage.update({
      where: { id: message.id },
      data: { ...data, status: data.status as DbSmsStatus },
    });
    if (updated.saleId) this.realtime.emit(SocketEvent.SALE_UPDATED, { saleId: updated.saleId });
    return updated;
  }

  private schedulePoll(delay: number): void {
    if (this.pollTimer || this.pollUnavailable) return;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      void this.poll();
    }, delay);
    // Таймер не держит процесс: сервер может остановиться, не дожидаясь опроса.
    this.pollTimer.unref?.();
  }

  /**
   * Уточняет доставку смс в пути. payom отдаёт последние сообщения страницами;
   * смотрятся первые три — этого хватает на сутки работы магазина.
   */
  async poll(): Promise<void> {
    if (this.polling || this.pollUnavailable || !this.settings.smsConfigured()) return;
    this.polling = true;
    try {
      const pending = await this.prisma.smsMessage.findMany({
        where: {
          status: 'SENT',
          providerId: { not: null },
          createdAt: { gte: new Date(Date.now() - POLL_WINDOW_MS) },
        },
      });
      if (pending.length === 0) return;

      const byProvider = new Map(pending.map((message) => [message.providerId!, message]));
      for (let page = 1; page <= 3 && byProvider.size > 0; page += 1) {
        const list = await this.payom.request<PayomMessage[] | null>(`/api/messages?page=${page}`);
        if (!Array.isArray(list) || list.length === 0) break;
        for (const item of list) {
          const message = item.id ? byProvider.get(item.id) : undefined;
          if (!message) continue;
          byProvider.delete(item.id!);
          const delivery = mapDelivery(item.deliveryStatus);
          if (delivery.status === 'SENT' && item.deliveryStatus === message.providerStatus)
            continue;
          await this.finish(message, { ...delivery, providerStatus: item.deliveryStatus ?? null });
        }
      }

      const still = await this.prisma.smsMessage.count({
        where: {
          status: 'SENT',
          providerId: { not: null },
          createdAt: { gte: new Date(Date.now() - POLL_WINDOW_MS) },
        },
      });
      if (still > 0) this.schedulePoll(this.pollInterval);
    } catch (error) {
      if (error instanceof PayomError && error.status === 403) {
        // Клиентскому токену payom список сообщений не отдаёт — доставку
        // сообщит уведомление на адрес сервера. Повторять незачем.
        this.pollUnavailable = true;
        this.logger.log(
          'payom не отдаёт список сообщений этому токену: доставку сообщит уведомление',
        );
        return;
      }
      // payom недоступен — попробуем позже, смс от этого не пострадают.
      this.logger.warn(`Доставка смс не уточнена: ${String(error)}`);
      this.schedulePoll(this.pollInterval);
    } finally {
      this.polling = false;
    }
  }

  /**
   * Уведомление payom о доставке смс. Адрес с секретом знает только payom;
   * чужой адрес — 404, будто его и нет. Незнакомое сообщение или формат —
   * ответ «принято», чтобы payom не повторял попытки впустую.
   */
  async handleWebhook(key: string, body: unknown): Promise<{ ok: true }> {
    const expected = this.webhookKey();
    const given = Buffer.from(key);
    if (
      !expected ||
      given.length !== expected.length ||
      !timingSafeEqual(given, Buffer.from(expected))
    ) {
      throw new NotFoundException();
    }

    const notice = parseDeliveryNotice(body);
    if (!notice) {
      const keys = body && typeof body === 'object' ? Object.keys(body).join(', ') : typeof body;
      this.logger.warn(`Уведомление payom без идентификатора смс: поля ${keys}`);
      return { ok: true };
    }

    const message = await this.prisma.smsMessage.findFirst({ where: { providerId: notice.id } });
    if (!message) return { ok: true };

    const delivery = mapDelivery(notice.status);
    // «В пути» после «доставлено» — запоздалое уведомление, его не слушаем.
    if (message.status === 'DELIVERED' && delivery.status === 'SENT') return { ok: true };
    await this.finish(message, { ...delivery, providerStatus: notice.status ?? null });
    return { ok: true };
  }

  /**
   * Подключение для раздела «СМС»: баланс берётся у payom прямо сейчас — по
   * нему и видно, пускает ли он сервер. Список одобренных имён отправителя
   * payom отдаёт не каждому токену; без него имя вписывается руками.
   */
  async status(): Promise<SmsStatusDto> {
    const sms = await this.settings.getSms();
    const recent = await this.prisma.smsMessage.findMany({
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { sale: { select: { number: true } } },
    });

    const base: SmsStatusDto = {
      configured: this.settings.smsConfigured(),
      reachable: false,
      error: null,
      balance: null,
      currency: null,
      senderNames: [],
      senderNamesAvailable: false,
      enabled: sms.enabled,
      senderName: sms.senderName,
      recent: recent.map((message) => this.toDto(message)),
    };
    if (!base.configured) return { ...base, error: 'Токен payom не задан на сервере' };

    let balance: { balance?: string | null; currency?: string | null } | null;
    try {
      balance = await this.payom.request<{
        balance?: string | null;
        currency?: string | null;
      } | null>('/api/balance');
    } catch (error) {
      return {
        ...base,
        error: error instanceof PayomError ? error.message : 'payom не отвечает',
      };
    }

    // Имена — по возможности: клиентскому токену payom отвечает «Отказано в
    // доступе», и это не значит, что смс не уйдут.
    let senderNames: string[] = [];
    let senderNamesAvailable = false;
    try {
      const senders = await this.payom.request<Array<{ name?: string; status?: string }> | null>(
        '/api/sender_names',
      );
      senderNames = (Array.isArray(senders) ? senders : [])
        .filter((sender) => sender.status === 'ACTIVE' && sender.name)
        .map((sender) => sender.name!);
      senderNamesAvailable = true;
    } catch {
      senderNamesAvailable = false;
    }

    return {
      ...base,
      reachable: true,
      balance: balance?.balance ?? null,
      currency: balance?.currency ?? null,
      senderNames,
      senderNamesAvailable,
    };
  }

  async updateSettings(input: UpdateSmsSettingsInput): Promise<SmsStatusDto> {
    await this.settings.updateSms({ enabled: input.enabled, senderName: input.senderName });
    return this.status();
  }

  /** Пробная смс на номер владельца: сразу видно, подключено ли всё. */
  async sendTest(target: SmsTargetInput): Promise<SmsMessageDto> {
    const { storeName } = await this.settings.get();
    const message = await this.prisma.smsMessage.create({
      data: {
        phone: target.phone,
        lang: target.lang,
        text: buildSmsTestText(storeName, target.lang),
      },
    });

    // Пробная уходит, даже если смс-чеки выключены: владелец проверяет
    // подключение до того, как включить их кассирам.
    const { senderName } = await this.settings.getSms();
    if (!this.settings.smsConfigured() || !senderName) {
      const failed = await this.finish(message, {
        status: 'FAILED',
        error: this.settings.smsConfigured()
          ? 'Не указано имя отправителя'
          : 'Смс не подключены: нет токена payom',
      });
      return this.toDto(failed);
    }
    return this.toDto(await this.dispatch(message, senderName));
  }
}
