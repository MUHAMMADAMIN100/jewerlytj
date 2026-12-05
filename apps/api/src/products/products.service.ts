import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, Product } from '@prisma/client';
import {
  SocketEvent,
  buildProductSearchText,
  generateInternalBarcode,
  normalizeForSearch,
  normalizeScannedBarcode,
  type AdjustStockInput,
  type CreateProductInput,
  type OutOfStockCountDto,
  type ProductDto,
  type PhotoEmbeddingInput,
  type PhotoIndexEntry,
  type ProductPhotoInput,
  type ProductQuery,
  type StockMovementDto,
  type UpdateProductInput,
  type UserRole,
} from '@chrono/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';

/** Что читается вместе с товаром: категория и идентификаторы фото. */
const productInclude = {
  category: { select: { nameRu: true, nameTj: true } },
  photos: { select: { id: true }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.ProductInclude;

type ProductWithCategory = Product & {
  category: { nameRu: string; nameTj: string } | null;
  photos: Array<{ id: string }>;
};

/** Больше трёх ракурсов распознаванию не помогает, а базу раздувает. */
const MAX_PHOTOS = 3;

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  /**
   * Превращает запись в ответ API.
   *
   * Закупочная цена вырезается для кассира целиком, а не обнуляется: ноль
   * означал бы «товар достался бесплатно» и искажал бы любые подсчёты, которые
   * клиент вздумает сделать сам.
   */
  private toDto(product: ProductWithCategory, role: UserRole): ProductDto {
    const dto: ProductDto = {
      id: product.id,
      nameRu: product.nameRu,
      nameTj: product.nameTj,
      barcode: product.barcode,
      barcodeGenerated: product.barcodeGenerated,
      sku: product.sku,
      categoryId: product.categoryId,
      categoryNameRu: product.category?.nameRu ?? null,
      categoryNameTj: product.category?.nameTj ?? null,
      price: product.price,
      stock: product.stock,
      minStock: product.minStock,
      archived: product.archived,
      photoIds: product.photos.map((photo) => photo.id),
      updatedAt: product.updatedAt.toISOString(),
    };

    if (role === 'OWNER') {
      dto.averageCost = product.averageCost;
    }

    return dto;
  }

  /**
   * Сообщает всем кассам о новой или изменённой карточке.
   *
   * Событие получают и кассиры, поэтому карточка идёт в кассирском виде, без
   * закупочной цены. Владелец свою себестоимость не теряет: клиент сохраняет
   * уже известное значение, а мутации владельца сами перечитывают каталог.
   */
  broadcast(product: ProductWithCategory): void {
    this.realtime.emit(SocketEvent.PRODUCT_UPSERTED, this.toDto(product, 'CASHIER'));
  }

  /**
   * Выдаёт следующий свободный внутренний штрихкод.
   *
   * Номер берётся из отдельной последовательности, а не из количества товаров:
   * удаление товара не должно приводить к повторной выдаче его кода. Совпадение
   * с уже занятым кодом всё же проверяется — товар мог прийти с заводским
   * кодом из нашего же диапазона.
   */
  private async generateBarcode(): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const sequence = await this.prisma.barcodeSequence.create({ data: {} });
      const barcode = generateInternalBarcode(sequence.id);
      const taken = await this.prisma.product.findUnique({
        where: { barcode },
        select: { id: true },
      });
      if (!taken) return barcode;
    }
    throw new ConflictException('Не удалось подобрать свободный штрихкод');
  }

  async list(query: ProductQuery, role: UserRole): Promise<ProductDto[]> {
    const where: Prisma.ProductWhereInput = {};

    if (!query.includeArchived) {
      where.archived = false;
    }
    if (query.categoryId) {
      where.categoryId = query.categoryId === 'none' ? null : query.categoryId;
    }
    if (query.lowStockOnly) {
      // То же правило, что у списка заканчивающихся: следить имеет смысл только
      // за товарами с заданным минимумом. Условие стоит в запросе, а не после
      // него, иначе постраничная выдача теряла бы товары.
      where.minStock = { gt: 0 };
      where.stock = { lte: this.prisma.product.fields.minStock };
    }
    if (query.outOfStockOnly) {
      // Как и метка «Нет в наличии» в списках: ноль или меньше — продали
      // больше, чем числилось.
      where.stock = { lte: 0 };
    }
    if (query.search) {
      // Сравнение идёт по заранее нормализованному полю, поэтому регистр и
      // буква «ё» обрабатываются одинаково независимо от локали базы.
      where.searchText = { contains: normalizeForSearch(query.search) };
    }

    const products = await this.prisma.product.findMany({
      where,
      include: productInclude,
      orderBy: [{ nameRu: 'asc' }],
      take: query.limit,
      skip: query.offset,
    });

    return products.map((product) => this.toDto(product, role));
  }

  async findById(id: string, role: UserRole): Promise<ProductDto> {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: productInclude,
    });
    if (!product) throw new NotFoundException('Товар не найден');
    return this.toDto(product, role);
  }

  /**
   * Ищет товар по отсканированному коду.
   *
   * Архивные товары тоже находятся: кассир должен понимать, что перед ним
   * снятая с продажи позиция, а не «товар не найден».
   */
  async findByBarcode(rawBarcode: string, role: UserRole): Promise<ProductDto> {
    const barcode = normalizeScannedBarcode(rawBarcode);
    const product = await this.prisma.product.findUnique({
      where: { barcode },
      include: productInclude,
    });
    if (!product) {
      throw new NotFoundException(`Товар со штрихкодом ${barcode} не найден`);
    }
    return this.toDto(product, role);
  }

  /**
   * Заводит товар.
   *
   * Кассир заводит товар только из прихода: остаток и закупочную цену ему
   * задаёт сам приход. Поэтому у кассира они всегда ноль — иначе товар
   * появился бы на складе без накладной, а закупочная цена, которую кассир
   * не видит, бралась бы из воздуха.
   */
  async create(input: CreateProductInput, userId: string, role: UserRole): Promise<ProductDto> {
    let barcode = input.barcode ? normalizeScannedBarcode(input.barcode) : undefined;
    let generated = false;

    if (!barcode) {
      barcode = await this.generateBarcode();
      generated = true;
    } else {
      const taken = await this.prisma.product.findUnique({
        where: { barcode },
        select: { nameRu: true },
      });
      if (taken) {
        throw new ConflictException(`Штрихкод уже занят товаром «${taken.nameRu}»`);
      }
    }

    const byCashier = role !== 'OWNER';
    const initialStock = byCashier ? 0 : (input.stock ?? 0);
    const averageCost = byCashier ? 0 : (input.averageCost ?? 0);
    // Товар называется одинаково на обоих языках: форма спрашивает название
    // один раз, а колонка сохранена ради уже выписанных чеков.
    const nameTj = input.nameTj?.trim() || input.nameRu;

    const product = await this.prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          nameRu: input.nameRu,
          nameTj,
          barcode,
          barcodeGenerated: generated,
          sku: input.sku ?? null,
          categoryId: input.categoryId ?? null,
          price: input.price,
          averageCost,
          stock: initialStock,
          minStock: input.minStock ?? 0,
          searchText: buildProductSearchText({
            nameRu: input.nameRu,
            nameTj,
            sku: input.sku ?? null,
            barcode,
          }),
        },
        include: productInclude,
      });

      // Начальный остаток — такое же движение склада, как и всё прочее.
      // Иначе история товара начиналась бы с необъяснимого количества.
      if (initialStock > 0) {
        await tx.stockMovement.create({
          data: {
            productId: created.id,
            kind: 'ADJUSTMENT',
            quantityDelta: initialStock,
            unitCost: averageCost,
            reason: 'RECOUNT',
            note: 'Остаток при заведении товара',
            stockAfter: initialStock,
            userId,
          },
        });
      }

      return created;
    });

    this.broadcast(product);
    return this.toDto(product, role);
  }

  async update(id: string, input: UpdateProductInput, userId: string): Promise<ProductDto> {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Товар не найден');

    const data: Prisma.ProductUpdateInput = {};

    if (input.nameRu !== undefined) {
      data.nameRu = input.nameRu;
      // Название меняется сразу в обеих колонках: второго поля в форме нет.
      data.nameTj = input.nameTj?.trim() || input.nameRu;
    } else if (input.nameTj !== undefined) {
      data.nameTj = input.nameTj;
    }
    if (input.sku !== undefined) data.sku = input.sku ?? null;
    if (input.price !== undefined) data.price = input.price;
    if (input.minStock !== undefined) data.minStock = input.minStock;
    if (input.archived !== undefined) data.archived = input.archived;
    if (input.averageCost !== undefined) data.averageCost = input.averageCost;

    if (input.categoryId !== undefined) {
      data.category = input.categoryId
        ? { connect: { id: input.categoryId } }
        : { disconnect: true };
    }

    if (input.barcode !== undefined) {
      const barcode = normalizeScannedBarcode(input.barcode);
      if (barcode !== existing.barcode) {
        const taken = await this.prisma.product.findUnique({
          where: { barcode },
          select: { id: true, nameRu: true },
        });
        if (taken && taken.id !== id) {
          throw new ConflictException(`Штрихкод уже занят товаром «${taken.nameRu}»`);
        }
        data.barcode = barcode;
        data.barcodeGenerated = false;
      }
    }

    // Остаток меняется только через движения склада, чтобы история не врала.
    if (input.stock !== undefined && input.stock !== existing.stock) {
      throw new BadRequestException(
        'Остаток меняется через корректировку склада, а не редактированием товара',
      );
    }

    // Поисковая строка пересобирается из итоговых значений: правка любого из
    // четырёх полей должна сразу отражаться в поиске.
    data.searchText = buildProductSearchText({
      nameRu: input.nameRu ?? existing.nameRu,
      nameTj: (data.nameTj as string | undefined) ?? existing.nameTj,
      sku: input.sku !== undefined ? (input.sku ?? null) : existing.sku,
      barcode: (data.barcode as string | undefined) ?? existing.barcode,
    });

    const product = await this.prisma.product.update({
      where: { id },
      data,
      include: productInclude,
    });

    this.broadcast(product);
    return this.toDto(product, 'OWNER');
  }

  /**
   * Заменяет заводской штрихкод на собственный.
   *
   * Нужно, когда код на упаковке затёрт или не читается сканером.
   */
  async regenerateBarcode(id: string): Promise<ProductDto> {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Товар не найден');

    const barcode = await this.generateBarcode();
    const product = await this.prisma.product.update({
      where: { id },
      data: {
        barcode,
        barcodeGenerated: true,
        searchText: buildProductSearchText({
          nameRu: existing.nameRu,
          nameTj: existing.nameTj,
          sku: existing.sku,
          barcode,
        }),
      },
      include: productInclude,
    });

    this.broadcast(product);
    return this.toDto(product, 'OWNER');
  }

  /**
   * Добавляет фото. Снимок и копию для списков уменьшает само устройство:
   * сервер только проверяет размер и хранит.
   */
  async addPhoto(productId: string, input: ProductPhotoInput, role: UserRole): Promise<ProductDto> {
    const embedded = input.embedding && input.embeddingModel;
    await this.prisma.$transaction(async (tx) => {
      // Строка товара под замком: два снимка, отправленные одновременно с
      // разных касс, не проскочат лимит вместе.
      const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;
      if (!locked) throw new NotFoundException('Товар не найден');
      const count = await tx.productPhoto.count({ where: { productId } });
      if (count >= MAX_PHOTOS) {
        throw new BadRequestException(
          `У товара уже ${MAX_PHOTOS} фото — удалите одно, чтобы добавить новое`,
        );
      }

      await tx.productPhoto.create({
        data: {
          productId,
          data: Buffer.from(input.data, 'base64'),
          thumb: Buffer.from(input.thumb, 'base64'),
          ...(embedded
            ? {
                embedding: Buffer.from(input.embedding!, 'base64'),
                embeddingModel: input.embeddingModel!,
              }
            : {}),
        },
      });
    });
    return this.afterPhotoChange(productId, role);
  }

  /** Фото товаров в продаже с отпечатками — касса сравнивает с ними снимок. */
  async photoIndex(): Promise<PhotoIndexEntry[]> {
    const photos = await this.prisma.productPhoto.findMany({
      where: { product: { archived: false } },
      select: { id: true, productId: true, embedding: true, embeddingModel: true },
      orderBy: { createdAt: 'asc' },
    });
    return photos.map((photo) => ({
      photoId: photo.id,
      productId: photo.productId,
      embedding: photo.embedding ? Buffer.from(photo.embedding).toString('base64') : null,
      embeddingModel: photo.embeddingModel,
    }));
  }

  /**
   * Дописывает отпечаток фото, у которого его нет или он от другой модели.
   * Считает его касса: у сервера нет модели, зато она есть у каждого браузера.
   */
  async setEmbedding(photoId: string, input: PhotoEmbeddingInput): Promise<void> {
    const updated = await this.prisma.productPhoto.updateMany({
      where: { id: photoId },
      data: {
        embedding: Buffer.from(input.embedding, 'base64'),
        embeddingModel: input.embeddingModel,
      },
    });
    if (updated.count === 0) throw new NotFoundException('Фото не найдено');
  }

  async removePhoto(productId: string, photoId: string, role: UserRole): Promise<ProductDto> {
    const removed = await this.prisma.productPhoto.deleteMany({
      where: { id: photoId, productId },
    });
    if (removed.count === 0) throw new NotFoundException('Фото не найдено');
    return this.afterPhotoChange(productId, role);
  }

  /** Фото меняет вид товара на всех кассах — рассылаем свежую карточку. */
  private async afterPhotoChange(productId: string, role: UserRole): Promise<ProductDto> {
    const product = await this.prisma.product.update({
      where: { id: productId },
      // Отметка изменения: иначе клиент с кэшем карточки не узнал бы о фото.
      data: { updatedAt: new Date() },
      include: productInclude,
    });
    this.broadcast(product);
    return this.toDto(product, role);
  }

  /** Байты фото или копии для списков. */
  async photo(photoId: string, size: 'full' | 'thumb'): Promise<Buffer> {
    const photo = await this.prisma.productPhoto.findUnique({
      where: { id: photoId },
      select: { data: size === 'full', thumb: size === 'thumb' },
    });
    const bytes = size === 'full' ? photo?.data : photo?.thumb;
    if (!bytes) throw new NotFoundException('Фото не найдено');
    return Buffer.from(bytes);
  }

  async archive(id: string): Promise<void> {
    const product = await this.prisma.product.findUnique({ where: { id } });
    if (!product) throw new NotFoundException('Товар не найден');

    // Товар не удаляется: на него ссылаются чеки, и удаление стёрло бы историю
    // продаж. Архивный товар просто не показывается на кассе.
    await this.prisma.product.update({ where: { id }, data: { archived: true } });
    this.realtime.emit(SocketEvent.PRODUCT_ARCHIVED, { productId: id });
  }

  async adjustStock(input: AdjustStockInput, userId: string): Promise<ProductDto> {
    const product = await this.prisma.product.findUnique({ where: { id: input.productId } });
    if (!product) throw new NotFoundException('Товар не найден');

    const delta = input.newStock - product.stock;
    if (delta === 0) {
      throw new BadRequestException('Остаток не изменился');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.product.update({
        where: { id: input.productId },
        data: { stock: input.newStock },
        include: productInclude,
      });

      await tx.stockMovement.create({
        data: {
          productId: input.productId,
          kind: 'ADJUSTMENT',
          quantityDelta: delta,
          unitCost: product.averageCost,
          reason: input.reason,
          note: input.note ?? null,
          stockAfter: input.newStock,
          userId,
        },
      });

      return next;
    });

    this.broadcast(updated);
    this.realtime.emit(SocketEvent.STOCK_CHANGED, [
      { productId: updated.id, stock: updated.stock, kind: 'ADJUSTMENT' },
    ]);
    return this.toDto(updated, 'OWNER');
  }

  async movements(productId: string, limit = 100): Promise<StockMovementDto[]> {
    const movements = await this.prisma.stockMovement.findMany({
      where: { productId },
      include: {
        product: { select: { nameRu: true } },
        user: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return movements.map((movement) => ({
      id: movement.id,
      productId: movement.productId,
      productNameRu: movement.product.nameRu,
      kind: movement.kind,
      quantityDelta: movement.quantityDelta,
      unitCost: movement.unitCost,
      reason: movement.note ?? movement.reason,
      referenceId: movement.referenceId,
      stockAfter: movement.stockAfter,
      createdAt: movement.createdAt.toISOString(),
      userName: movement.user?.fullName ?? null,
    }));
  }

  /**
   * Сколько товаров нет в наличии — число рядом с разделом «Нет в наличии»
   * в меню. Отдельным запросом, а не списком: меню видно на каждой странице.
   */
  async outOfStockCount(): Promise<OutOfStockCountDto> {
    const count = await this.prisma.product.count({
      where: { archived: false, stock: { lte: 0 } },
    });
    return { count };
  }

  /** Товары, которых осталось меньше минимума. Показывается владельцу. */
  async lowStock(role: UserRole): Promise<ProductDto[]> {
    const products = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM products
      WHERE archived = false AND stock <= "minStock" AND "minStock" > 0
      ORDER BY stock ASC
      LIMIT 200
    `;

    if (products.length === 0) return [];

    const full = await this.prisma.product.findMany({
      where: { id: { in: products.map((row) => row.id) } },
      include: productInclude,
      orderBy: { stock: 'asc' },
    });

    return full.map((product) => this.toDto(product, role));
  }
}
