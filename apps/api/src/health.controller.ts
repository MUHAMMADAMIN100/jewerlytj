import { Controller, Get } from '@nestjs/common';
import { Public } from './common/auth.decorators';
import { PrismaService } from './prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Проверка живости для Railway и для клиента.
   *
   * Запрос к базе включён намеренно: приложение, поднявшееся без базы, для
   * кассы бесполезно, и балансировщик должен считать его нездоровым.
   */
  @Public()
  @Get()
  async check() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok', time: new Date().toISOString() };
  }
}
