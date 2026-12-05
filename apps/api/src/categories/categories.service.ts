import { Injectable, NotFoundException } from '@nestjs/common';
import {
  SocketEvent,
  type CategoryDto,
  type CategoryInput,
  type CategoryStockDto,
} from '@chrono/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  async list(): Promise<CategoryDto[]> {
    const categories = await this.prisma.category.findMany({
      orderBy: { nameRu: 'asc' },
      include: { _count: { select: { products: { where: { archived: false } } } } },
    });

    return categories.map((category) => ({
      id: category.id,
      nameRu: category.nameRu,
      nameTj: category.nameTj,
      productCount: category._count.products,
    }));
  }

  /**
   * Сколько товаров в каждой категории и сколько их штук осталось — для
   * выбора категории в «Товарах»: «Парфюм · 41 · 68 шт.». Отдельной строкой
   * (categoryId: null) — товары без категории. Категория без товаров тоже в
   * списке, с нулями.
   *
   * Остаток ниже нуля (продали больше, чем числилось) считается нулём: в
   * списке такой товар — «Нет в наличии», и итог сходится с тем, что видно
   * в строках.
   */
  async stock(): Promise<CategoryStockDto[]> {
    // Число товаров и сумма остатков — одним запросом: между ними не
    // вклинится продажа.
    const [categories, groups] = await Promise.all([
      this.prisma.category.findMany({ select: { id: true } }),
      this.prisma.$queryRaw<Array<{ categoryId: string | null; products: number; stock: number }>>`
        SELECT "categoryId",
               count(*)::int AS products,
               coalesce(sum(GREATEST(stock, 0)), 0)::int AS stock
          FROM products
         WHERE NOT archived
         GROUP BY "categoryId"`,
    ]);

    const byCategory = new Map(groups.map((group) => [group.categoryId, group]));
    const entry = (categoryId: string | null): CategoryStockDto => {
      const group = byCategory.get(categoryId);
      return {
        categoryId,
        productCount: group?.products ?? 0,
        stockTotal: group?.stock ?? 0,
      };
    };
    return [...categories.map((category) => entry(category.id)), entry(null)];
  }

  /**
   * Новая категория. Если такая уже есть (без учёта регистра), возвращается
   * она: категории заводят и владелец, и кассир, и второй «Casio» в выборе
   * категории только путал бы.
   */
  async create(input: CategoryInput): Promise<CategoryDto> {
    // Сравнение — здесь, а не в базе: регистр кириллицы база сравнивает
    // по-разному в зависимости от своих языковых настроек. Категорий
    // немного, все они и так приходят в список целиком.
    const key = input.nameRu.trim().toLocaleLowerCase('ru');
    const existing = (await this.list()).find(
      (category) => category.nameRu.trim().toLocaleLowerCase('ru') === key,
    );
    if (existing) return existing;

    const category = await this.prisma.category.create({
      data: { nameRu: input.nameRu, nameTj: input.nameTj?.trim() || input.nameRu },
    });
    const dto: CategoryDto = { ...category, productCount: 0 };
    this.realtime.emit(SocketEvent.CATEGORY_UPSERTED, dto);
    return dto;
  }

  async update(id: string, input: CategoryInput): Promise<CategoryDto> {
    const exists = await this.prisma.category.findUnique({ where: { id } });
    if (!exists) throw new NotFoundException('Категория не найдена');

    const category = await this.prisma.category.update({
      where: { id },
      data: { nameRu: input.nameRu, nameTj: input.nameTj?.trim() || input.nameRu },
      include: { _count: { select: { products: { where: { archived: false } } } } },
    });

    const dto: CategoryDto = {
      id: category.id,
      nameRu: category.nameRu,
      nameTj: category.nameTj,
      productCount: category._count.products,
    };
    this.realtime.emit(SocketEvent.CATEGORY_UPSERTED, dto);
    return dto;
  }

  /**
   * Удаляет категорию, не трогая товары.
   *
   * У товаров категория просто обнуляется (onDelete: SetNull) — удаление
   * справочника не должно уносить с собой номенклатуру.
   */
  async remove(id: string): Promise<void> {
    const exists = await this.prisma.category.findUnique({ where: { id } });
    if (!exists) throw new NotFoundException('Категория не найдена');
    await this.prisma.category.delete({ where: { id } });
  }
}
