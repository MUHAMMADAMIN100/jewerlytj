import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Settings } from '@prisma/client';
import { SocketEvent, type SettingsDto, type UpdateSettingsInput } from '@chrono/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';

/** Настройки хранятся одной строкой с фиксированным идентификатором. */
const SETTINGS_ID = 1;

/** Смс-чеки в настройках: включены ли и от какого имени отправителя. */
export interface SmsSettings {
  enabled: boolean;
  senderName: string | null;
}

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly config: ConfigService,
  ) {}

  /** Задан ли токен payom на сервере. Сам токен наружу не отдаётся никогда. */
  smsConfigured(): boolean {
    return Boolean(this.config.get<string>('PAYOM_TOKEN')?.trim());
  }

  private toDto(settings: Settings): SettingsDto {
    return {
      storeName: settings.storeName,
      storeAddress: settings.storeAddress,
      storePhone: settings.storePhone,
      receiptFooter: settings.receiptFooter,
      cashierMaxDiscountBasisPoints: settings.cashierMaxDiscountBasisPoints,
      lowStockThreshold: settings.lowStockThreshold,
      // Поле телефона в окне оплаты появляется, только когда смс реально
      // уйдёт: иначе кассир вписывал бы номер впустую.
      smsReady: this.smsConfigured() && settings.smsEnabled && Boolean(settings.smsSenderName),
    };
  }

  /**
   * Строка настроек, созданная при первом обращении.
   *
   * Свежая база не содержит строки настроек, и без этого вся система не
   * запускалась бы до ручного заполнения справочника.
   */
  private row(): Promise<Settings> {
    return this.prisma.settings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID },
      update: {},
    });
  }

  async get(): Promise<SettingsDto> {
    return this.toDto(await this.row());
  }

  async getSms(): Promise<SmsSettings> {
    const settings = await this.row();
    return { enabled: settings.smsEnabled, senderName: settings.smsSenderName };
  }

  async update(input: UpdateSettingsInput): Promise<SettingsDto> {
    const settings = await this.prisma.settings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID, ...input },
      update: input,
    });

    const dto = this.toDto(settings);
    this.realtime.emit(SocketEvent.SETTINGS_UPDATED, dto);
    return dto;
  }

  /** Смс-чеки включают и выключают отдельно: форма магазина их не трогает. */
  async updateSms(input: SmsSettings): Promise<SettingsDto> {
    const data = { smsEnabled: input.enabled, smsSenderName: input.senderName };
    const settings = await this.prisma.settings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID, ...data },
      update: data,
    });

    const dto = this.toDto(settings);
    this.realtime.emit(SocketEvent.SETTINGS_UPDATED, dto);
    return dto;
  }
}
