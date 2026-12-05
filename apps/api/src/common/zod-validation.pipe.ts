import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { ZodSchema } from 'zod';

/**
 * Проверяет тело или параметры запроса схемой из общего пакета.
 *
 * Одна и та же схема валидирует форму на клиенте и запрос на сервере, поэтому
 * сообщения об ошибках совпадают слово в слово, а контракты не могут разойтись.
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodSchema<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);

    if (!result.success) {
      const issues = result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));

      throw new BadRequestException({
        statusCode: 400,
        message: issues[0]?.message ?? 'Некорректные данные',
        issues,
      });
    }

    return result.data;
  }
}
