import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { RealtimeService, STORE_ROOM } from './realtime.service';

/**
 * Точка входа WebSocket.
 *
 * Токен проверяется один раз при подключении: дальше сокет уже доверенный, и
 * события летят без накладных расходов на проверку подписи.
 */
@WebSocketGateway({
  // Источник проверяется в handleConnection: к WebSocket браузер CORS не
  // применяет, а список из окружения к моменту разбора декоратора ещё не прочитан.
  cors: { origin: true, credentials: true },
  // Сразу websocket, без предварительного long-polling: на мобильной сети это
  // экономит несколько сотен миллисекунд на каждом переподключении.
  transports: ['websocket', 'polling'],
  // Значения по умолчанию (пинг раз в 25 секунд, ожидание ответа 20) означают,
  // что кассир узнаёт об обрыве почти через минуту. За это время он успеет
  // пробить чек и решить, что тот сохранён. Восемь секунд — разумный предел
  // для торгового зала на мобильном интернете.
  pingInterval: 8000,
  pingTimeout: 8000,
})
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  private server!: Server;

  constructor(
    private readonly realtime: RealtimeService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  afterInit(server: Server): void {
    this.realtime.attach(server);
    this.logger.log('Шлюз реального времени запущен');
  }

  async handleConnection(client: Socket): Promise<void> {
    // Тот же список, что у REST (main.ts). Пустой означает «любой сайт».
    const origins = (this.config.get<string>('CORS_ORIGINS') ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    const origin = client.handshake.headers.origin;
    if (origins.length > 0 && origin && !origins.includes(origin)) {
      client.disconnect(true);
      return;
    }

    const token =
      (client.handshake.auth?.token as string | undefined) ??
      (typeof client.handshake.query.token === 'string' ? client.handshake.query.token : undefined);

    if (!token) {
      client.disconnect(true);
      return;
    }

    try {
      const payload = await this.jwtService.verifyAsync<{ sub: string; login: string }>(token, {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      });
      client.data.userId = payload.sub;
      await client.join(STORE_ROOM);
    } catch {
      client.disconnect(true);
    }
  }
}
