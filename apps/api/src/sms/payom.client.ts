import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Шлюзы payom.tj. Первым идёт нидерландский: сервер на Railway стоит в
 * Амстердаме, до него ближе. Российский — запасной на случай обрыва связи.
 */
const DEFAULT_HOSTS = ['https://gateway-p22.payom.tj', 'https://gateway.payom.tj'];

/** Сколько ждать ответа payom, прежде чем попробовать другой шлюз. */
const TIMEOUT_MS = 10_000;

/** Ошибка payom с понятным кассиру объяснением. */
export class PayomError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Что payom пишет об ошибке — в разных ответах поле называется по-разному. */
function payomDetail(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  for (const key of ['detail', 'message', 'hydra:description', 'title']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim() && value !== 'An error occurred') {
      return value.trim();
    }
  }
  const violations = record.violations;
  if (Array.isArray(violations) && violations.length > 0) {
    const first = violations[0] as Record<string, unknown>;
    if (typeof first.message === 'string') return first.message;
  }
  return null;
}

/** Ответ payom с ошибкой — словами, которые владелец поймёт без документации. */
export function describePayomError(status: number, data: unknown): string {
  const detail = payomDetail(data);
  if (status === 401) return 'payom не принял токен: проверьте токен на сервере';
  if (status === 403 && detail && /ip/i.test(detail)) {
    return 'payom не пускает сервер: отключите проверку белого списка IP в настройках payom';
  }
  if (status === 402) return 'На счету payom не хватает денег';
  return detail ? `payom: ${detail}` : `payom ответил ошибкой ${status}`;
}

/**
 * Запросы к payom.tj.
 *
 * Токен живёт только в переменной окружения сервера (PAYOM_TOKEN) и не
 * попадает ни в ответы кассе, ни в журнал. PAYOM_BASE_URL подменяет адреса
 * шлюзов — для проверок на тестовой замене payom.
 */
@Injectable()
export class PayomClient {
  constructor(private readonly config: ConfigService) {}

  private token(): string | null {
    return this.config.get<string>('PAYOM_TOKEN')?.trim() || null;
  }

  private hosts(): string[] {
    const custom = this.config.get<string>('PAYOM_BASE_URL')?.trim();
    if (!custom) return DEFAULT_HOSTS;
    return custom
      .split(',')
      .map((host) => host.trim().replace(/\/+$/, ''))
      .filter(Boolean);
  }

  /**
   * Запрос к API payom. Обрыв связи, таймаут или сбой самого payom (5xx) —
   * повод попробовать второй шлюз; отказ по существу (4xx) — нет: другой
   * шлюз ответит так же.
   */
  async request<T>(
    path: string,
    init: { method?: 'GET' | 'POST'; body?: unknown } = {},
  ): Promise<T> {
    const token = this.token();
    if (!token) throw new PayomError('Токен payom не задан на сервере', 0);

    let failure: PayomError | null = null;
    for (const host of this.hosts()) {
      let response: Response;
      try {
        response = await fetch(`${host}${path}`, {
          method: init.method ?? 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
          ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        failure = new PayomError('payom не отвечает: нет связи с сервисом смс', 0);
        continue;
      }

      const text = await response.text();
      let data: unknown = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }

      if (response.status >= 500) {
        failure = new PayomError(describePayomError(response.status, data), response.status);
        continue;
      }
      if (!response.ok)
        throw new PayomError(describePayomError(response.status, data), response.status);
      return data as T;
    }
    throw failure ?? new PayomError('payom не отвечает: нет связи с сервисом смс', 0);
  }
}
