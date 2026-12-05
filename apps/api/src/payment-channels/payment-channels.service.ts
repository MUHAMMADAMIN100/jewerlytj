import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  SocketEvent,
  normalizeForSearch,
  type PaymentBreakdown,
  type PaymentChannelDto,
  type PaymentChannelInput,
  type UpdatePaymentChannelInput,
} from '@chrono/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';

/**
 * Справочник безналичных способов оплаты.
 *
 * Список ведёт владелец: сегодня это «Карта DC» и «Alif», завтра добавится
 * новый банк — без программиста. Способ, по которому уже были продажи, не
 * удаляется, а скрывается: старые чеки и отчёты должны сохранить название.
 */
@Injectable()
export class PaymentChannelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  async list(): Promise<PaymentChannelDto[]> {
    const channels = await this.prisma.paymentChannel.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: { _count: { select: { payments: true, debtPayments: true } } },
    });

    return channels.map((channel) => ({
      id: channel.id,
      name: channel.name,
      active: channel.active,
      sortOrder: channel.sortOrder,
      used: channel._count.payments + channel._count.debtPayments > 0,
    }));
  }

  /** Рассылает весь справочник: кассы сразу видят новый способ или его исчезновение. */
  private async broadcast(): Promise<PaymentChannelDto[]> {
    const channels = await this.list();
    this.realtime.emit(SocketEvent.PAYMENT_CHANNELS_CHANGED, channels);
    return channels;
  }

  /**
   * Название уникально без учёта регистра: «alif» и «Alif» — один и тот же способ.
   *
   * Сравнение идёт в JavaScript, а не через `mode: 'insensitive'`: тот
   * превращается в ILIKE, а в кластере с локалью C кириллица по регистру не
   * сворачивается, и «эсхата» прошла бы рядом с «Эсхата». Способов единицы,
   * читать их все дёшево.
   */
  private async assertNameFree(name: string, exceptId?: string) {
    const wanted = normalizeForSearch(name);
    const channels = await this.prisma.paymentChannel.findMany();
    const taken = channels.find(
      (channel) => channel.id !== exceptId && normalizeForSearch(channel.name) === wanted,
    );
    if (taken) {
      throw new ConflictException(
        taken.active
          ? `Способ «${taken.name}» уже есть`
          : `Способ «${taken.name}» уже есть, но скрыт — включите его`,
      );
    }
  }

  async create(input: PaymentChannelInput): Promise<PaymentChannelDto[]> {
    await this.assertNameFree(input.name);

    // Конец списка считается по всем способам, включая скрытые: иначе новый
    // получил бы тот же номер, что скрытый, и порядок стал бы случайным.
    const last = await this.prisma.paymentChannel.aggregate({ _max: { sortOrder: true } });
    await this.prisma.paymentChannel.create({
      data: { name: input.name, sortOrder: (last._max.sortOrder ?? 0) + 1 },
    });
    return this.broadcast();
  }

  async update(id: string, input: UpdatePaymentChannelInput): Promise<PaymentChannelDto[]> {
    const channel = await this.prisma.paymentChannel.findUnique({ where: { id } });
    if (!channel) throw new NotFoundException('Способ оплаты не найден');
    if (input.name !== undefined) await this.assertNameFree(input.name, id);

    await this.prisma.paymentChannel.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
    });
    return this.broadcast();
  }

  async remove(id: string): Promise<PaymentChannelDto[]> {
    const channel = await this.prisma.paymentChannel.findUnique({
      where: { id },
      include: { _count: { select: { payments: true, debtPayments: true } } },
    });
    if (!channel) throw new NotFoundException('Способ оплаты не найден');
    // Погашения долга на этот банк — такие же деньги в выписке, как продажи.
    if (channel._count.payments + channel._count.debtPayments > 0) {
      throw new ConflictException(
        `По способу «${channel.name}» уже были продажи — его можно только скрыть`,
      );
    }

    await this.prisma.paymentChannel.delete({ where: { id } });
    return this.broadcast();
  }

  /**
   * Проверяет безналичные способы в новом чеке и возвращает их названия для
   * снимка в чеке.
   *
   * Скрытый способ не принимается: владелец убрал его, потому что деньги туда
   * больше не идут.
   */
  async resolveForSale(channelIds: string[]): Promise<Map<string, string>> {
    if (channelIds.length === 0) return new Map();

    const channels = await this.prisma.paymentChannel.findMany({
      where: { id: { in: channelIds } },
    });
    const byId = new Map(channels.map((channel) => [channel.id, channel]));

    for (const id of channelIds) {
      const channel = byId.get(id);
      if (!channel) {
        throw new NotFoundException('Способ оплаты не найден. Обновите страницу.');
      }
      if (!channel.active) {
        throw new ConflictException(`Способ «${channel.name}» отключён. Выберите другой.`);
      }
    }

    return new Map(channels.map((channel) => [channel.id, channel.name]));
  }

  /**
   * Разбивка денег по способам оплаты для смены и отчётов.
   *
   * Действующие способы показываются всегда, даже с нулём: вечером кассир
   * сверяет каждый банк с выпиской, и «Alif: 0.00» — тоже ответ. Скрытые —
   * только если по ним что-то пришло за период.
   */
  async breakdown(where: Prisma.PaymentWhereInput): Promise<PaymentBreakdown> {
    const [rows, channels] = await Promise.all([
      this.prisma.payment.groupBy({
        by: ['method', 'channelId'],
        where,
        _sum: { amount: true },
        _count: true,
      }),
      this.prisma.paymentChannel.findMany({
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

    // Оплата — одна строка на способ в чеке (пара «способ, банк» в чеке
    // уникальна), поэтому число строк и есть число чеков.
    let cash = 0;
    let cashCount = 0;
    let debt = 0;
    let debtCount = 0;
    const byChannelId = new Map<string, { amount: number; count: number }>();
    for (const row of rows) {
      const amount = row._sum.amount ?? 0;
      if (row.method === 'CASH') {
        cash += amount;
        cashCount += row._count;
      } else if (row.method === 'DEBT') {
        debt += amount;
        debtCount += row._count;
      } else if (row.channelId) {
        const current = byChannelId.get(row.channelId) ?? { amount: 0, count: 0 };
        byChannelId.set(row.channelId, {
          amount: current.amount + amount,
          count: current.count + row._count,
        });
      }
    }

    const byChannel = channels
      .filter((channel) => channel.active || (byChannelId.get(channel.id)?.amount ?? 0) > 0)
      .map((channel) => ({
        channelId: channel.id,
        name: channel.name,
        amount: byChannelId.get(channel.id)?.amount ?? 0,
        count: byChannelId.get(channel.id)?.count ?? 0,
      }));

    return {
      cash,
      cashCount,
      cashless: byChannel.reduce((sum, row) => sum + row.amount, 0),
      byChannel,
      debt,
      debtCount,
    };
  }

  /**
   * Погашения долгов по способам — для смены и отчётов. Наличные идут в
   * ящик, безнал — в выписку своего банка.
   */
  async debtRepayments(where: Prisma.DebtPaymentWhereInput): Promise<{
    cash: number;
    cashless: number;
    count: number;
    byChannel: Array<{ channelId: string; name: string; amount: number }>;
  }> {
    const [rows, channels] = await Promise.all([
      this.prisma.debtPayment.groupBy({
        by: ['method', 'channelId'],
        where,
        _sum: { amount: true },
        _count: true,
      }),
      this.prisma.paymentChannel.findMany({
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

    let cash = 0;
    let count = 0;
    const byChannelId = new Map<string, number>();
    for (const row of rows) {
      const amount = row._sum.amount ?? 0;
      count += row._count;
      if (row.method === 'CASH') cash += amount;
      else if (row.channelId) {
        byChannelId.set(row.channelId, (byChannelId.get(row.channelId) ?? 0) + amount);
      }
    }

    // Только банки, на которые что-то пришло: погашения бывают редко, и
    // строки с нулями по каждому банку только мешали бы.
    const byChannel = channels
      .filter((channel) => (byChannelId.get(channel.id) ?? 0) > 0)
      .map((channel) => ({
        channelId: channel.id,
        name: channel.name,
        amount: byChannelId.get(channel.id) ?? 0,
      }));

    return {
      cash,
      cashless: byChannel.reduce((sum, row) => sum + row.amount, 0),
      count,
      byChannel,
    };
  }
}
