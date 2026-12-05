import type { AuthTokensDto } from '@chrono/shared';
import { tokenStorage } from './tokens';

/**
 * HTTP-клиент.
 *
 * Отвечает за три вещи, которые иначе расползлись бы по всему приложению:
 * подстановку токена, одноразовое обновление сессии при 401 и понятное
 * разделение «сервер отказал» и «сети нет».
 */

const BASE_URL = import.meta.env.VITE_API_URL ?? '';

/** Полный адрес ресурса API — для тегов <img>, которые идут мимо fetch. */
export function apiUrl(path: string): string {
  return `${BASE_URL}/api${path}`;
}

/**
 * Предел ожидания ответа.
 *
 * Мобильная сеть часто не рвёт соединение, а просто перестаёт отвечать:
 * запрос висит, браузер ошибки не выдаёт, и кассир смотрит на «Сохраняем
 * чек…» неограниченно долго. Пятнадцать секунд — заметно больше любого
 * нормального ответа и заметно меньше терпения человека у очереди.
 */
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Совмещает сигнал вызывающего кода с таймером.
 *
 * AbortSignal.any есть не во всех браузерах, поэтому при его отсутствии
 * берётся только таймер: отмена запроса при уходе со страницы — приятная
 * мелочь, а защита от зависания обязательна.
 */
function withTimeout(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  if (!signal) return timeout;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : timeout;
}

/** Ошибка, на которую ответил сервер. Содержит статус и текст для кассира. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly issues?: Array<{ field: string; message: string }>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Сети нет или сервер недоступен.
 *
 * Отделена от ApiError намеренно: при ней нельзя ни разлогинивать кассира, ни
 * откатывать оптимистичные изменения как «отвергнутые сервером» — запрос
 * просто не дошёл и может быть повторён.
 */
export class NetworkError extends Error {
  constructor(message = 'Нет связи с сервером') {
    super(message);
    this.name = 'NetworkError';
  }
}

type SessionListener = () => void;
const sessionExpiredListeners = new Set<SessionListener>();

/** Сообщает приложению, что сессия окончательно истекла. */
export function onSessionExpired(listener: SessionListener): () => void {
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
}

function notifySessionExpired(): void {
  tokenStorage.clearTokensKeepUser();
  for (const listener of sessionExpiredListeners) listener();
}

/**
 * Обновление токена выполняется один раз на все параллельные запросы.
 *
 * Касса дёргает несколько ручек сразу; без этой блокировки каждая из них
 * начала бы своё обновление, а поскольку refresh-токен одноразовый, все
 * запросы кроме первого получили бы отказ и выбросили кассира из системы.
 */
let refreshPromise: Promise<boolean> | null = null;

export async function refreshSession(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const refreshToken = tokenStorage.getRefreshToken();
    if (!refreshToken) return false;

    try {
      const response = await fetch(`${BASE_URL}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
        signal: withTimeout(),
      });

      if (!response.ok) {
        // Сервер ответил отказом — сессия действительно недействительна.
        notifySessionExpired();
        return false;
      }

      const tokens = (await response.json()) as AuthTokensDto;
      tokenStorage.save(tokens.accessToken, tokens.refreshToken, tokens.user);
      return true;
    } catch {
      // Ответа не было вовсе: это обрыв связи, а не отказ в доступе.
      // Токены сохраняем — они, скорее всего, ещё действительны.
      return false;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** Внутренний флаг: не пытаться обновлять сессию повторно. */
  skipRefresh?: boolean;
}

async function performRequest(path: string, options: RequestOptions): Promise<Response> {
  const token = tokenStorage.getAccessToken();

  try {
    return await fetch(`${BASE_URL}/api${path}`, {
      method: options.method ?? 'GET',
      headers: {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: withTimeout(options.signal),
    });
  } catch (error) {
    // Истёкший таймер приходит как TimeoutError и означает ровно то же, что
    // и обрыв: ответа нет. Отмена вызывающим кодом — другое дело, её надо
    // пропустить наверх как есть.
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new NetworkError('Сервер не ответил вовремя');
    }
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw options.signal?.aborted ? error : new NetworkError('Сервер не ответил вовремя');
    }
    throw new NetworkError();
  }
}

/**
 * Обращения, для которых 401 — это ответ по существу, а не истёкшая сессия.
 *
 * На форме входа 401 означает «неверный логин или пароль». Попытка обновить
 * сессию здесь бессмысленна — её ещё нет, — а её неудача подменяла сообщение
 * сервера на «Сессия истекла, войдите заново». Кассир видел жалобу на сессию
 * вместо подсказки, что он ошибся в логине.
 */
function isAuthEntryPoint(path: string): boolean {
  return (
    path.startsWith('/auth/login') ||
    path.startsWith('/auth/pin') ||
    path.startsWith('/auth/refresh')
  );
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response = await performRequest(path, options);

  if (response.status === 401 && !options.skipRefresh && !isAuthEntryPoint(path)) {
    const refreshed = await refreshSession();
    if (refreshed) {
      response = await performRequest(path, { ...options, skipRefresh: true });
    } else if (tokenStorage.getAccessToken() === null) {
      throw new ApiError('Сессия истекла, войдите заново', 401);
    } else {
      // Токен на месте, но обновиться не вышло из-за связи.
      throw new NetworkError();
    }
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const payload = data as
      | { message?: string | string[]; issues?: Array<{ field: string; message: string }> }
      | string
      | null;

    const message =
      typeof payload === 'string'
        ? payload
        : Array.isArray(payload?.message)
          ? payload.message.join(', ')
          : (payload?.message ?? `Ошибка ${response.status}`);

    throw new ApiError(
      message,
      response.status,
      typeof payload === 'object' && payload !== null ? payload.issues : undefined,
    );
  }

  return data as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => apiRequest<T>(path, signal ? { signal } : {}),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'POST', body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PUT', body }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: 'DELETE' }),
};

/** Человеческое сообщение об ошибке для показа кассиру. */
export function describeError(error: unknown): string {
  if (error instanceof NetworkError) return error.message;
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Неизвестная ошибка';
}
