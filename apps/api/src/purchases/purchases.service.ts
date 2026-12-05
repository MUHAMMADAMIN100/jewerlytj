import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  SocketEvent,
  recalculateAverageCost,
  type CreatePurchaseInput,
  type Paged,
  type PurchaseDto,
  type StockChangedPayload,
  type UserRole,
} from '@chrono/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';

const purchaseInclude = {
  items: { include: { product: { select: { nameRu: true, barcode: true } } } },
  user: { select: { fullName: true } },
} satisfies Prisma.PurchaseInclude;

type PurchaseWithRelations = Prisma.PurchaseGetPayload<{ include: typeof purchaseInclude }>;

@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  private toDto(purchase: PurchaseWithRelations): PurchaseDto {
    return {
      id: purchase.id,
      number: purchase.number,
      supplier: purchase.supplier,
      note: purchase.note,
      items: purchase.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        nameRu: item.product.nameRu,
        barcode: item.product.barcode,
        quantity: item.quantity,
        unitCost: item.unitCost,
        total: item.total,
      })),
      total: purchase.total,
      createdAt: purchase.createdAt.toISOString(),
      userName: purchase.user.fullName,
    };
  }

  async create(input: CreatePurchaseInput, userId: string, role: UserRole): Promise<PurchaseDto> {
    // Нулевая цена тянет себестоимость товара вниз, и прибыль в отчётах
    // завышается. Владелец видит прежнюю цену и вправе оставить ноль, а у
    // кассира пустое поле — почти всегда забытая цена из накладной.
    if (role !== 'OWNER' && input.items.some((item) => item.unitCost <= 0)) {
      throw new BadRequestException('Укажите закупочную цену из накладной');
    }

    const productIds = [...new Set(input.items.map((item) => item.productId))];
    const products = await this.prisma.product.findMany({ where: { id: { in: productIds } } });

    if (products.length !== productIds.length) {
      throw new NotFoundException('Один из товаров больше не существует');
    }

    const total = input.items.reduce((sum, item) => sum + item.quantity * item.unitCost, 0);
    const stockChanges: StockChangedPayload[] = [];

    const purchase = await this.prisma.$transaction(async (tx) => {
      const created = await tx.purchase.create({
        data: {
          supplier: input.supplier ?? null,
          note: input.note ?? null,
          total,
          userId,
          items: {
            create: input.items.map((item) => ({
              productId: item.productId,
              quantity: item.quantity,
              unitCost: item.unitCost,
              total: item.quantity * item.unitCost,
            })),
          },
        },
        include: purchaseInclude,
      });

      // Позиции обрабатываются по очереди, а не пакетом: если один товар попал
      // в накладную дважды по разным ценам, средняя себестоимость должна
      // пересчитаться дважды, последовательно.
      for (const item of input.items) {
        const current = await tx.product.findUniqueOrThrow({
          where: { id: item.productId },
          select: { stock: true, averageCost: true },
        });

        const averageCost = recalculateAverageCost(
          current.stock,
          current.averageCost,
          item.quantity,
          item.unitCost,
        );

        const updated = await tx.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity }, averageCost },
          select: { id: true, stock: true },
        });

        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            kind: 'PURCHASE',
            quantityDelta: item.quantity,
            unitCost: item.unitCost,
            referenceId: created.id,
            stockAfter: updated.stock,
            userId,
          },
        });

        stockChanges.push({ productId: updated.id, stock: updated.stock, kind: 'PURCHASE' });
      }

      return created;
    });

    // Себестоимость по сокету не рассылается: событие получают и кассиры.
    // Владелец, проведший приход, перечитывает каталог сам, а по приходу
    // кассира — получив это событие с видом PURCHASE.
    this.realtime.emit(SocketEvent.STOCK_CHANGED, stockChanges);

    return this.toDto(purchase);
  }

  async list(limit = 50): Promise<PurchaseDto[]> {
    const purchases = await this.prisma.purchase.findMany({
      include: purchaseInclude,
      orderBy: [{ createdAt: 'desc' }, { number: 'desc' }],
      take: limit,
    });
    return purchases.map((purchase) => this.toDto(purchase));
  }

  /** Накладные по страницам: доступны все, а не только последние 50. */
  async listPage(page: number, pageSize: number): Promise<Paged<PurchaseDto>> {
    const [total, purchases] = await Promise.all([
      this.prisma.purchase.count(),
      this.prisma.purchase.findMany({
        include: purchaseInclude,
        orderBy: [{ createdAt: 'desc' }, { number: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { items: purchases.map((purchase) => this.toDto(purchase)), total, page, pageSize };
  }

  async findById(id: string): Promise<PurchaseDto> {
    const purchase = await this.prisma.purchase.findUnique({
      where: { id },
      include: purchaseInclude,
    });
    if (!purchase) throw new NotFoundException('Накладная не найдена');
    return this.toDto(purchase);
  }
}
