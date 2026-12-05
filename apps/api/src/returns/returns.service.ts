import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  SocketEvent,
  type CreateReturnInput,
  type ReturnDto,
  type StockChangedPayload,
  type UserRole,
} from '@chrono/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { ShiftsService } from '../shifts/shifts.service';
import { DebtsService } from '../debts/debts.service';
import { calculateRefundAmount } from './refund-amount';

const returnInclude = {
  items: true,
  sale: { select: { number: true } },
  cashier: { select: { fullName: true } },
} satisfies Prisma.ReturnInclude;

type ReturnWithRelations = Prisma.ReturnGetPayload<{ include: typeof returnInclude }>;

@Injectable()
export class ReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly shifts: ShiftsService,
    private readonly debts: DebtsService,
  ) {}

  private toDto(entity: ReturnWithRelations): ReturnDto {
    return {
      id: entity.id,
      number: entity.number,
      saleId: entity.saleId,
      saleNumber: entity.sale.number,
      shiftId: entity.shiftId,
      cashierId: entity.cashierId,
      cashierName: entity.cashier.fullName,
      items: entity.items.map((item) => ({
        id: item.id,
        saleItemId: item.saleItemId,
        productId: item.productId,
        nameRu: item.nameRu,
        quantity: item.quantity,
        amount: item.amount,
      })),
      total: entity.total,
      debtWrittenOff: entity.debtWrittenOff,
      reason: entity.reason,
      createdAt: entity.createdAt.toISOString(),
    };
  }

  async create(input: CreateReturnInput, user: { id: string; role: UserRole }): Promise<ReturnDto> {
    const existing = await this.prisma.return.findUnique({
      where: { id: input.id },
      include: returnInclude,
    });
    if (existing) return this.toDto(existing);

    const shift = await this.shifts.requireOpenShift(user.id);

    const sale = await this.prisma.sale.findUnique({
      where: { id: input.saleId },
      include: { items: true },
    });
    if (!sale) throw new NotFoundException('Чек не найден');
    if (sale.canceledAt) throw new BadRequestException('Чек удалён — возврат по нему невозможен');

    const saleItemById = new Map(sale.items.map((item) => [item.id, item]));

    // Сколько денег за каждую позицию уже вернули. Нужно, чтобы последний
    // частичный возврат закрыл позицию ровно в её сумму, без потерянного дирама
    // от округлений предыдущих возвратов.
    const previousRefunds = await this.prisma.returnItem.groupBy({
      by: ['saleItemId'],
      where: { saleItemId: { in: sale.items.map((item) => item.id) } },
      _sum: { amount: true, quantity: true },
    });
    const refundedBySaleItem = new Map(
      previousRefunds.map((row) => [
        row.saleItemId,
        { amount: row._sum.amount ?? 0, quantity: row._sum.quantity ?? 0 },
      ]),
    );

    // Одна позиция, указанная в запросе дважды, складывается: иначе каждая
    // половина прошла бы проверку остатка по отдельности.
    const requestedBySaleItem = new Map<string, number>();
    for (const item of input.items) {
      requestedBySaleItem.set(
        item.saleItemId,
        (requestedBySaleItem.get(item.saleItemId) ?? 0) + item.quantity,
      );
    }
    const requestedItems = [...requestedBySaleItem].map(([saleItemId, quantity]) => ({
      saleItemId,
      quantity,
    }));

    const prepared = requestedItems.map((requested) => {
      const saleItem = saleItemById.get(requested.saleItemId);
      if (!saleItem) {
        throw new BadRequestException('Позиция не относится к этому чеку');
      }

      const alreadyReturned = saleItem.returnedQuantity;
      const remaining = saleItem.quantity - alreadyReturned;
      if (requested.quantity > remaining) {
        throw new BadRequestException(
          `«${saleItem.nameRu}»: можно вернуть не больше ${remaining} шт.`,
        );
      }

      const refunded = refundedBySaleItem.get(saleItem.id) ?? { amount: 0, quantity: 0 };

      const amount = calculateRefundAmount({
        lineTotal: saleItem.total,
        soldQuantity: saleItem.quantity,
        returnedQuantity: alreadyReturned,
        refundedAmount: refunded.amount,
        quantity: requested.quantity,
      });

      return {
        saleItem,
        quantity: requested.quantity,
        amount,
        cost: saleItem.unitCost * requested.quantity,
      };
    });

    const total = prepared.reduce((sum, item) => sum + item.amount, 0);
    const costTotal = prepared.reduce((sum, item) => sum + item.cost, 0);
    const stockChanges: StockChangedPayload[] = [];

    let debtId: string | null = null;

    const created = await this.prisma.$transaction(async (tx) => {
      // Строка чека под замком: возврат и одновременное удаление чека не
      // проскочат вместе — второй увидит результат первого.
      const [locked] = await tx.$queryRaw<Array<{ canceledAt: Date | null }>>`
        SELECT "canceledAt" FROM sales WHERE id = ${sale.id}::uuid FOR UPDATE`;
      if (locked?.canceledAt) {
        throw new BadRequestException('Чек удалён — возврат по нему невозможен');
      }

      // Товар из чека «в долг» сначала гасит долг: деньги за него покупатель
      // ещё не приносил, выдавать их из ящика нельзя. Наличными уходит
      // только то, что сверх остатка долга, — предоплата и погашения.
      const writeOff = await this.debts.writeOffByReturn(tx, sale.id, total);
      debtId = writeOff?.debtId ?? null;

      const entity = await tx.return.create({
        data: {
          id: input.id,
          saleId: sale.id,
          shiftId: shift.id,
          cashierId: user.id,
          total,
          profitReversed: total - costTotal,
          debtWrittenOff: writeOff?.writtenOff ?? 0,
          reason: input.reason ?? null,
          items: {
            create: prepared.map((item) => ({
              saleItemId: item.saleItem.id,
              productId: item.saleItem.productId,
              nameRu: item.saleItem.nameRu,
              quantity: item.quantity,
              amount: item.amount,
              cost: item.cost,
            })),
          },
        },
        include: returnInclude,
      });

      for (const item of prepared) {
        // Остаток к возврату проверен выше, но между проверкой и записью мог
        // пройти параллельный возврат того же чека. Условное обновление
        // повторяет проверку атомарно: не прошла — откатывается всё.
        const claimed = await tx.saleItem.updateMany({
          where: {
            id: item.saleItem.id,
            returnedQuantity: { lte: item.saleItem.quantity - item.quantity },
          },
          data: { returnedQuantity: { increment: item.quantity } },
        });
        if (claimed.count === 0) {
          throw new BadRequestException(
            `«${item.saleItem.nameRu}»: эту позицию уже вернули. Обновите чек.`,
          );
        }

        const updated = await tx.product.update({
          where: { id: item.saleItem.productId },
          data: { stock: { increment: item.quantity } },
          select: { id: true, stock: true },
        });

        await tx.stockMovement.create({
          data: {
            productId: item.saleItem.productId,
            kind: 'RETURN',
            quantityDelta: item.quantity,
            unitCost: item.saleItem.unitCost,
            referenceId: entity.id,
            stockAfter: updated.stock,
            userId: user.id,
          },
        });

        stockChanges.push({ productId: updated.id, stock: updated.stock, kind: 'RETURN' });
      }

      return entity;
    });

    const dto = this.toDto(created);
    this.realtime.emit(SocketEvent.STOCK_CHANGED, stockChanges);
    this.realtime.emit(SocketEvent.RETURN_CREATED, dto);
    if (debtId) await this.debts.broadcast(debtId);
    return dto;
  }

  /** Возврат по идентификатору. Кассиру — только свой. */
  async findById(id: string, user: { id: string; role: UserRole }): Promise<ReturnDto> {
    const entity = await this.prisma.return.findUnique({ where: { id }, include: returnInclude });
    if (!entity || (user.role === 'CASHIER' && entity.cashierId !== user.id)) {
      throw new NotFoundException('Возврат не найден');
    }
    return this.toDto(entity);
  }

  async list(user: { id: string; role: UserRole }, limit = 50): Promise<ReturnDto[]> {
    const entities = await this.prisma.return.findMany({
      where: user.role === 'OWNER' ? {} : { cashierId: user.id },
      include: returnInclude,
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return entities.map((entity) => this.toDto(entity));
  }
}
