import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import helmet from 'helmet';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: false });
  // Фото товара приходит в base64: 1.5 МБ кадра — это около 2 МБ текста.
  // Стандартных 100 КБ ему мало.
  app.useBodyParser('json', { limit: '3mb' });
  const logger = new Logger('Bootstrap');

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(compression());

  /**
   * Список разрешённых источников задаётся переменной окружения.
   *
   * Домен фронтенда на Vercel меняется на каждом превью, поэтому список
   * разбирается из строки, а не зашивается в код.
   */
  const origins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.length === 0) {
    // Пустой список означает «принимать запросы с любого сайта». В разработке
    // это удобно, в бою — нет: чужая страница сможет обращаться к API от
    // имени открытой у кассира вкладки. Молча оставлять так нельзя, поэтому
    // предупреждение выводится при каждом запуске.
    logger.warn(
      'CORS_ORIGINS не задан: сервер принимает запросы с любого сайта. ' +
        'Укажите адрес фронтенда, чтобы закрыть API от посторонних страниц.',
    );
  }

  app.enableCors({
    origin: origins.length > 0 ? origins : true,
    credentials: true,
  });

  app.setGlobalPrefix('api');

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');

  logger.log(`Бэкенд слушает порт ${port}`);
}

void bootstrap();
