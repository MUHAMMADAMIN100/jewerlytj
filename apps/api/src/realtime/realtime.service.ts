import { Injectable, Logger } from '@nestjs/common';
import type { Server } from 'socket.io';
import { SocketEvent, type SocketEventMap } from '@chrono/shared';

/** Комната, в которую входят все устройства магазина. */
export const STORE_ROOM = 'store';

/**
 * Рассылает события подключённым устройствам.
 *
 * Отделён от шлюза, чтобы доменные сервисы не зависели от инфраструктуры
 * WebSocket: им нужен только метод «сообщи остальным», а как именно устроено
 * соединение — их не касается.
 */
@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  private server: Server | null = null;

  /** Вызывается шлюзом сразу после инициализации сервера. */
  attach(server: Server): void {
    this.server = server;
  }

  emit<E extends SocketEvent>(event: E, payload: SocketEventMap[E]): void {
    if (!this.server) {
      // До подъёма шлюза события просто некому слушать. Это не ошибка:
      // единственный источник правды — база, клиент дочитает её при подключении.
      this.logger.debug(`Событие ${event} отброшено: шлюз ещё не запущен`);
      return;
    }
    this.server.to(STORE_ROOM).emit(event, payload);
  }

  /** Сколько устройств сейчас на связи. Показывается владельцу в настройках. */
  async connectedCount(): Promise<number> {
    if (!this.server) return 0;
    const sockets = await this.server.in(STORE_ROOM).fetchSockets();
    return sockets.length;
  }
}
