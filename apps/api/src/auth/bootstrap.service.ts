import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Создание первого владельца при пустой базе.
 *
 * Без этого свежеразвёрнутая система непригодна: миграции создают таблицы, но
 * ни одного пользователя в них нет, и войти некому.
 *
 * Наполнение демонстрационными данными для этого не годится. Оно заводит
 * учётные записи с общеизвестными паролями, а система считает деньги: такие
 * учётки в бою — прямой путь к тому, что посторонний откроет смену и проведёт
 * возврат на свой карман.
 *
 * Логин и пароль берутся из окружения и применяются ровно один раз — пока в
 * базе нет ни одного владельца. Дальше учётными записями занимается сам
 * владелец через настройки.
 */
@Injectable()
export class BootstrapService implements OnApplicationBootstrap {
  private readonly logger = new Logger(BootstrapService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    let owners: number;

    try {
      owners = await this.prisma.user.count({ where: { role: 'OWNER' } });
    } catch (error) {
      // P2021 — таблицы нет, то есть миграции не применились. Ошибка Prisma
      // сама по себе говорит только «table does not exist», и разбираться в
      // ней посреди развёртывания неприятно.
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2021') {
        this.logger.error(
          'Таблиц в базе нет: миграции не применились. ' +
            'Скрипт start пакета api выполняет `prisma migrate deploy` перед запуском — ' +
            'проверьте, что платформа запускает именно его и что DATABASE_URL указывает на нужную базу.',
        );
      }
      throw error;
    }

    if (owners > 0) return;

    const login = this.config.get<string>('BOOTSTRAP_OWNER_LOGIN')?.trim();
    const password = this.config.get<string>('BOOTSTRAP_OWNER_PASSWORD');
    const fullName = this.config.get<string>('BOOTSTRAP_OWNER_NAME')?.trim() || 'Владелец';

    if (!login || !password) {
      this.logger.warn(
        'В базе нет ни одного владельца, и войти невозможно. ' +
          'Задайте BOOTSTRAP_OWNER_LOGIN и BOOTSTRAP_OWNER_PASSWORD и перезапустите сервис.',
      );
      return;
    }

    if (password.length < 8) {
      this.logger.error(
        'BOOTSTRAP_OWNER_PASSWORD короче восьми символов. Владелец не создан: ' +
          'система считает деньги, и слабый пароль здесь недопустим.',
      );
      return;
    }

    // Гонка возможна, если Railway поднял несколько экземпляров разом.
    // Уникальность логина в базе не даст создать двух владельцев.
    try {
      await this.prisma.user.create({
        data: {
          login,
          fullName,
          role: 'OWNER',
          passwordHash: await bcrypt.hash(password, 10),
        },
      });
      this.logger.log(`Создан владелец «${fullName}» с логином ${login}`);
    } catch {
      this.logger.log('Владелец уже создан другим экземпляром приложения');
    }
  }
}
