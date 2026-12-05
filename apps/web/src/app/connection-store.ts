import { create } from 'zustand';

/**
 * Состояние связи с сервером.
 *
 * Складывается из двух источников, и оба нужны:
 *
 * — браузер сообщает о пропаже сети мгновенно, событием `offline`, но ничего
 *   не знает о том, жив ли сервер;
 * — сокет знает о сервере, но замечает обрыв только по неотвеченному
 *   пингу, а это до двадцати секунд. Ждать столько у кассы нельзя: кассир
 *   успеет пробить чек и решить, что он сохранён.
 *
 * Связь считается живой, только когда согласны оба.
 */
interface ConnectionState {
  /** Сокет подключён к серверу. */
  socketConnected: boolean;
  /** Браузер видит сеть. */
  networkOnline: boolean;
  /** Была ли связь потеряна хотя бы раз — чтобы показать «восстановлена». */
  wasDisconnected: boolean;

  setConnected: (connected: boolean) => void;
  setNetworkOnline: (online: boolean) => void;
}

export const useConnectionStore = create<ConnectionState>((set) => ({
  // При запуске соединение ещё устанавливается; мигать предупреждением в
  // первую секунду незачем.
  socketConnected: true,
  networkOnline: typeof navigator === 'undefined' ? true : navigator.onLine,
  wasDisconnected: false,

  setConnected: (connected) =>
    set((state) => ({
      socketConnected: connected,
      wasDisconnected: state.wasDisconnected || !connected,
    })),

  setNetworkOnline: (online) =>
    set((state) => ({
      networkOnline: online,
      wasDisconnected: state.wasDisconnected || !online,
    })),
}));

/** Есть ли связь прямо сейчас. */
export function useIsConnected(): boolean {
  return useConnectionStore((state) => state.socketConnected && state.networkOnline);
}

/**
 * Подписывает хранилище на события сети браузера.
 *
 * Вызывается один раз при старте приложения, вне React: событие может
 * прийти раньше, чем смонтируется первый компонент.
 */
export function watchNetworkStatus(): void {
  if (typeof window === 'undefined') return;

  const update = () => useConnectionStore.getState().setNetworkOnline(navigator.onLine);

  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
}
