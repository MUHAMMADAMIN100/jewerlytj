import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  MoneyError,
  SocketEvent,
  buildDebtSearchText,
  calculateSaleTotals,
  normalizeForSearch,
  phoneDigits,
  type OrderDto,
  type OrderInput,
  type OrderListDto,
  type OrderQuery,
  type OrderStatus,
  type SaleDto,
  type SaleTotals,
  type SellOrderInput,
  type StockChangedPayload,
  type UserRole,
} from '@chrono/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { SalesService } from '../sales/sales.service';
import { coverPhotoId, productCoverPhoto } from '../sales/sale-mappers';
import {
  assertEnoughStock,
  lockProducts,
  moveReservation,
  quantitiesByProduct,
  type LockedProduct,
} from './order-stock';

const orderInclude = {
  items: {
    orderBy: { nameRu: 'asc' },
    include: { product: { select: { stock: true, ...productCoverPhoto.select } } },
  },
  // Действующий чек проданного заказа. Удалённые чеки остаются в истории
  // продаж, но заказ на них уже не ссылается как на свою продажу.
  sales: {
    where: { canceledAt: null },
    select: { id: true, number: true },
    take: 1,
  },
} satisfies Prisma.OrderInclude;

type OrderRow = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;
type Tx = Prisma.TransactionClient;

/** Кто работает с заказом. */
interface Actor {
  id: string;
  role: UserRole;
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly sales: SalesService,
  ) {}

  private toDto(order: OrderRow): OrderDto {
    const sale = order.sales[0];
    return {
      id: order.id,
      number: order.number,
      status: order.status as OrderStatus,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      address: order.address,
      comment: order.comment,
      items: order.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        nameRu: item.nameRu,
        nameTj: item.nameTj,
        barcode: item.barcode,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        discount: item.discount,
        total: item.total,
        stock: item.product.stock,
      })),
      subtotal: order.subtotal,
      discount: order.discount,
      total: order.total,
      createdByName: order.createdByName,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      soldAt: order.soldAt?.toISOString() ?? null,
      sale: sale && order.status === 'SOLD' ? { id: sale.id, number: sale.number } : null,
      canceledAt: order.canceledAt?.toISOString() ?? null,
      canceledByName: order.canceledByName,
      coverPhotoId: coverPhotoId(order.items),
    };
  }

  /** Поиск: номер заказа, цифры телефона или имя клиента. */
  private searchWhere(search: string | undefined): Prisma.OrderWhereInput {
    if (!search) return {};
    const digits = phoneDigits(search);
    const onlyDigits = /^[\d\s+()№#-]+$/.test(search) && digits.length > 0;
    if (!onlyDigits) return { searchText: { contains: normalizeForSearch(search) } };
    const number = Number(digits);
    return {
      OR: [
        ...(Number.isSafeInteger(number) && digits.length <= 9 ? [{ number }] : []),
        { searchText: { contains: digits } },
      ],
    };
  }

  async list(query: OrderQuery): Promise<OrderListDto> {
    const search = this.searchWhere(query.search);
    const where: Prisma.OrderWhereInput = { ...search, status: query.status };

    const [total, orders, grouped] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        include: orderInclude,
        // Новые — по времени поступления, свежие сверху; проданные — по
        // дате продажи; удалённые — по дате удаления.
        orderBy:
          query.status === 'SOLD'
            ? [{ soldAt: 'desc' }, { number: 'desc' }]
            : query.status === 'CANCELED'
              ? [{ canceledAt: 'desc' }, { number: 'desc' }]
              : [{ createdAt: 'desc' }, { number: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.order.groupBy({ by: ['status'], where: search, _count: true }),
    ]);

    const counts: Record<OrderStatus, number> = { NEW: 0, SOLD: 0, CANCELED: 0 };
    for (const row of grouped) counts[row.status as OrderStatus] = row._count;

    return {
      items: orders.map((order) => this.toDto(order)),
      total,
      page: query.page,
      pageSize: query.pageSize,
      counts,
    };
  }

  async findById(id: string): Promise<OrderDto> {
    const order = await this.prisma.order.findUnique({ where: { id }, include: orderInclude });
    if (!order) throw new NotFoundException('Заказ не найден');
    return this.toDto(order);
  }

  private async actorName(id: string): Promise<string> {
    const user = await this.prisma.user.findUnique({ where: { id }, select: { fullName: true } });
    return user?.fullName ?? '';
  }

  /** Блокирует строку заказа и проверяет, что его ещё можно менять. */
  private async lockOpenOrder(tx: Tx, id: string): Promise<void> {
    const [locked] = await tx.$queryRaw<Array<{ status: string }>>`
      SELECT status FROM orders WHERE id = ${id}::uuid FOR UPDATE`;
    if (!locked) throw new NotFoundException('Заказ не найден');
    if (locked.status === 'SOLD') throw new BadRequestException('Проданный заказ менять нельзя');
    if (locked.status === 'CANCELED')
      throw new BadRequestException('Удалённый заказ менять нельзя');
  }

  /**
   * Позиции и итоги заказа. Цена — прежняя, если товар уже был в заказе
   * (её обещали клиенту), иначе — сегодняшняя из каталога.
   */
  private async priceLines(
    tx: Tx,
    input: OrderInput,
    locked: Map<string, LockedProduct>,
    keptPrices: Map<string, number>,
  ): Promise<{
    totals: SaleTotals;
    snapshot: Map<string, { nameRu: string; nameTj: string; barcode: string }>;
  }> {
    const ids = input.items.map((item) => item.productId);
    const products = await tx.product.findMany({ where: { id: { in: ids } } });
    const byId = new Map(products.map((product) => [product.id, product]));

    for (const item of input.items) {
      const product = byId.get(item.productId);
      if (!product || !locked.has(item.productId)) {
        throw new NotFoundException('Один из товаров больше не существует');
      }
      if (product.archived && !keptPrices.has(item.productId)) {
        throw new BadRequestException(`Товар «${product.nameRu}» в архиве — его нельзя добавить`);
      }
    }

    let totals: SaleTotals;
    try {
      totals = calculateSaleTotals(
        input.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: keptPrices.get(item.productId) ?? byId.get(item.productId)!.price,
          discount: item.discount,
        })),
        0,
      );
    } catch (error) {
      if (error instanceof MoneyError) throw new BadRequestException(error.message);
      throw error;
    }

    const snapshot = new Map(
      products.map((product) => [
        product.id,
        { nameRu: product.nameRu, nameTj: product.nameTj, barcode: product.barcode },
      ]),
    );
    return { totals, snapshot };
  }

  private itemsData(
    totals: SaleTotals,
    snapshot: Map<string, { nameRu: string; nameTj: string; barcode: string }>,
  ): Prisma.OrderItemCreateWithoutOrderInput[] {
    return totals.lines.map((line) => {
      const product = snapshot.get(line.productId)!;
      return {
        product: { connect: { id: line.productId } },
        nameRu: product.nameRu,
        nameTj: product.nameTj,
        barcode: product.barcode,
        unitPrice: line.unitPrice,
        quantity: line.quantity,
        discount: line.totalDiscount,
        total: line.netTotal,
      };
    });
  }

  private customerData(input: OrderInput) {
    return {
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      address: input.address || null,
      comment: input.comment || null,
      searchText: buildDebtSearchText({
        customerName: input.customerName,
        customerPhone: input.customerPhone,
      }),
    };
  }

  private announce(orderId: string, stockChanges: StockChangedPayload[]): void {
    if (stockChanges.length > 0) this.realtime.emit(SocketEvent.STOCK_CHANGED, stockChanges);
    this.realtime.emit(SocketEvent.ORDER_CHANGED, { orderId });
  }

  /** Новый заказ: товар сразу бронируется. */
  async create(input: OrderInput, user: Actor): Promise<OrderDto> {
    const createdByName = await this.actorName(user.id);
    const stockChanges: StockChangedPayload[] = [];

    const orderId = await this.prisma.$transaction(async (tx) => {
      const need = quantitiesByProduct(input.items);
      const locked = await lockProducts(tx, [...need.keys()]);
      const { totals, snapshot } = await this.priceLines(tx, input, locked, new Map());
      await this.sales.assertDiscountAllowed(totals.subtotal, totals.discountTotal, user.role);
      assertEnoughStock(locked, need);

      const order = await tx.order.create({
        data: {
          ...this.customerData(input),
          subtotal: totals.subtotal,
          discount: totals.discountTotal,
          total: totals.total,
          createdById: user.id,
          createdByName,
          items: { create: this.itemsData(totals, snapshot) },
        },
        select: { id: true },
      });

      for (const [productId, quantity] of need) {
        await moveReservation(
          tx,
          { productId, delta: quantity, orderId: order.id, userId: user.id },
          stockChanges,
        );
      }
      return order.id;
    });

    this.announce(orderId, stockChanges);
    return this.findById(orderId);
  }

  /**
   * Правка заказа до продажи. Бронь меняется ровно на разницу: добавили
   * штуку — забронирована ещё одна, убрали товар — он вернулся на склад.
   */
  async update(id: string, input: OrderInput, user: Actor): Promise<OrderDto> {
    const stockChanges: StockChangedPayload[] = [];

    await this.prisma.$transaction(async (tx) => {
      await this.lockOpenOrder(tx, id);
      const current = await tx.order.findUniqueOrThrow({ where: { id }, include: { items: true } });

      const before = quantitiesByProduct(current.items);
      const after = quantitiesByProduct(input.items);
      const locked = await lockProducts(tx, [...new Set([...before.keys(), ...after.keys()])]);

      const keptPrices = new Map(current.items.map((item) => [item.productId, item.unitPrice]));
      const { totals, snapshot } = await this.priceLines(tx, input, locked, keptPrices);

      // Скидку проверяют, только если её увеличили: кассир, поправивший адрес,
      // не упрётся в скидку, которую раньше дал владелец.
      if (totals.discountTotal > current.discount) {
        await this.sales.assertDiscountAllowed(totals.subtotal, totals.discountTotal, user.role);
      }

      const deltas = new Map<string, number>();
      for (const productId of new Set([...before.keys(), ...after.keys()])) {
        deltas.set(productId, (after.get(productId) ?? 0) - (before.get(productId) ?? 0));
      }
      assertEnoughStock(locked, deltas);

      await tx.orderItem.deleteMany({ where: { orderId: id } });
      await tx.order.update({
        where: { id },
        data: {
          ...this.customerData(input),
          subtotal: totals.subtotal,
          discount: totals.discountTotal,
          total: totals.total,
          items: { create: this.itemsData(totals, snapshot) },
        },
      });

      for (const [productId, delta] of deltas) {
        await moveReservation(tx, { productId, delta, orderId: id, userId: user.id }, stockChanges);
      }
    });

    this.announce(id, stockChanges);
    return this.findById(id);
  }

  /**
   * Удаление заказа владельцем: бронь снимается, товар снова в продаже, а
   * заказ остаётся на вкладке «Удалённые» с отметкой, кто и когда удалил.
   * Повторное удаление ничего не меняет.
   */
  async cancel(id: string, user: Actor): Promise<OrderDto> {
    const canceledByName = await this.actorName(user.id);
    const stockChanges: StockChangedPayload[] = [];

    const changed = await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ status: string }>>`
        SELECT status FROM orders WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked) throw new NotFoundException('Заказ не найден');
      if (locked.status === 'CANCELED') return false;
      if (locked.status === 'SOLD') {
        throw new BadRequestException(
          'Заказ уже продан. Удалите его чек в истории продаж — заказ снова станет новым.',
        );
      }

      const items = await tx.orderItem.findMany({ where: { orderId: id } });
      const quantities = quantitiesByProduct(items);
      await lockProducts(tx, [...quantities.keys()]);
      for (const [productId, quantity] of quantities) {
        await moveReservation(
          tx,
          { productId, delta: -quantity, orderId: id, userId: user.id },
          stockChanges,
        );
      }

      await tx.order.update({
        where: { id },
        data: {
          status: 'CANCELED',
          canceledAt: new Date(),
          canceledById: user.id,
          canceledByName,
        },
      });
      return true;
    });

    if (changed) this.announce(id, stockChanges);
    return this.findById(id);
  }

  /** Продажа заказа: чек в смене того, кто продаёт. */
  sell(id: string, input: SellOrderInput, user: Actor): Promise<SaleDto> {
    return this.sales.sellOrder(id, input, user);
  }
}
