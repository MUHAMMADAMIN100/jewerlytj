import { io, type Socket } from 'socket.io-client';
import type { SocketEvent, SocketEventMap } from '@chrono/shared';
import { refreshSession } from './client';
import { onTokensSaved, tokenStorage } from './tokens';

/**
 * Соединение реального времени.
 *
 * Держится одно на приложение. Пересоздаётся только при смене пользователя:
 * переподключением после обрыва занимается сам socket.io, и вмешательство
 * извне обычно приводит к лавине соединений.
 */

const BASE_URL = import.meta.env.VITE_API_URL ?? '';

let socket: Socket | null = null;

type ConnectionListener = (connected: boolean) => void;
const connectionListeners = new Set<ConnectionListener>();

export function onConnectionChange(listener: ConnectionListener): () => void {
  connectionListeners.add(listener);
  return () => connectionListeners.delete(listener);
}

function notifyConnection(connected: boolean): void {
  for (const listener of connectionListeners) listener(connected);
}

/**
 * Сколько раз подряд сокет обновляет сессию после отказа сервера.
 *
 * Сервер отключает сокет с просроченным токеном, и сам socket.io после такого
 * отключения не переподключается: касса показывала «нет связи», хотя данные
 * по HTTP шли. Попыток немного — если сервер отказывает и со свежим токеном,
 * дело не в токене, и крутиться в цикле незачем.
 */
const MAX_AUTH_RETRIES = 3;
let authRetries = 0;

/**
 * Сколько соединение должно продержаться, чтобы попытки снова стали
 * доступны.
 *
 * Сбрасывать счётчик на каждом «connect» нельзя: сервер, который принимает
 * сокет и тут же отключает (адрес сайта не из его списка), так гонял обновление
 * сессии по кругу десятки раз в секунду, а одноразовые refresh-токены в этой
 * гонке рано или поздно выбивали кассира на экран входа.
 */
const STABLE_CONNECTION_MS = 10_000;
let stableTimer: ReturnType<typeof setTimeout> | undefined;

/** Переподключает сокет, если он есть и сейчас не на связи. */
function reconnectIfIdle(): void {
  if (socket && !socket.connected && tokenStorage.getAccessToken()) socket.connect();
}

// HTTP-клиент обновил сессию — сокет пробует снова, уже с новым токеном.
onTokensSaved(reconnectIfIdle);

export function connectSocket(): Socket {
  if (socket) {
    if (!socket.connected) socket.connect();
    return socket;
  }

  socket = io(BASE_URL || window.location.origin, {
    path: '/socket.io',
    // Токен берётся в момент каждого подключения, а не один раз при
    // создании сокета: после обновления сессии переподключение идёт уже со
    // свежим токеном.
    auth: (callback) => callback({ token: tokenStorage.getAccessToken() }),
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    // Быстрые первые попытки: в магазине связь чаще моргает на секунду, чем
    // пропадает надолго.
    reconnectionDelay: 400,
    reconnectionDelayMax: 5000,
    timeout: 8000,
  });

  socket.on('connect', () => {
    clearTimeout(stableTimer);
    stableTimer = setTimeout(() => (authRetries = 0), STABLE_CONNECTION_MS);
    notifyConnection(true);
  });
  socket.on('disconnect', (reason) => {
    clearTimeout(stableTimer);
    notifyConnection(false);
    // «io server disconnect» — сервер отверг токен. Обновляем сессию и
    // подключаемся снова; остальные причины socket.io переживает сам.
    if (reason === 'io server disconnect' && authRetries < MAX_AUTH_RETRIES) {
      authRetries += 1;
      void refreshSession().then((refreshed) => {
        if (refreshed) reconnectIfIdle();
      });
    }
  });
  socket.on('connect_error', () => notifyConnection(false));

  return socket;
}

export function disconnectSocket(): void {
  socket?.disconnect();
  socket = null;
  // Выход или смена кассира: у следующего соединения попытки свои.
  clearTimeout(stableTimer);
  authRetries = 0;
  notifyConnection(false);
}

export function isSocketConnected(): boolean {
  return socket?.connected ?? false;
}

/** Подписывается на событие сервера и возвращает функцию отписки. */
export function subscribe<E extends SocketEvent>(
  event: E,
  handler: (payload: SocketEventMap[E]) => void,
): () => void {
  // socket.io выводит тип слушателя из собственной карты событий и на
  // обобщённом параметре разрешить её не может. Наша карта строже, поэтому
  // здесь — единственное место, где типы двух систем стыкуются вручную.
  const active = connectSocket() as unknown as {
    on: (event: string, listener: (payload: SocketEventMap[E]) => void) => void;
    off: (event: string, listener: (payload: SocketEventMap[E]) => void) => void;
  };

  active.on(event, handler);
  return () => {
    active.off(event, handler);
  };
}
