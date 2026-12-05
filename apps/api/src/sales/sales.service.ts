import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma, Product } from '@prisma/client';
import {
  MoneyError,
  SocketEvent,
  buildDebtSearchText,
  calculateSaleTotals,
  formatMoney,
  type CreateSaleInput,
  type Paged,
  type PaymentMethod,
  type SaleCancelBlock,
  type SaleDto,
  type SaleTotals,
  type SalesSummaryDto,
  type SellOrderInput,
  type SmsStatus,
  type SmsTargetInput,
  type StockChangedPayload,
  type UserRole,
} from '@chrono/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { PaymentChannelsService } from '../payment-channels/payment-channels.service';
import { ShiftsService } from '../shifts/shifts.service';
import { SettingsService } from '../settings/settings.service';
import { DebtsService } from '../debts/debts.service';
import { SmsService } from '../sms/sms.service';
import { localToday, resolvePeriod } from '../reports/period';
import { lockProducts, moveReservation, quantitiesByProduct } from '../orders/order-stock';
import { byPaymentOrder, coverPhotoId, productCoverPhoto, saleItemToDto } from './sale-mappers';

/** Фильтры истории продаж: смена, номер чека, период и способ оплаты. */
interface SalesFilter {
  shiftId?: string;
  limit?: number;
  search?: string;
  from?: string;
  to?: string;
  method?: PaymentMethod;
  channelId?: string;
}

/** Что Prisma возвращает вместе с чеком, чтобы собрать полный ответ. */
const saleInclude = {
  // С обложкой товара: строка чека в истории показывает фото покупки.
  items: { orderBy: { nameRu: 'asc' }, include: { product: productCoverPhoto } },
  payments: true,
  cashier: { select: { fullName: true } },
  debt: {
    select: {
      id: true,
      customerName: true,
      customerPhone: true,
      dueDate: true,
      paid: true,
      writtenOff: true,
    },
  },
  order: { select: { number: true } },
  // Последний смс-чек: его статус и показывается в чеке.
  smsMessages: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { phone: true, status: true, error: true },
  },
} satisfies Prisma.SaleInclude;

/** Почему чек нельзя удалить — теми же словами на кнопке и в ответе сервера. */
export const CANCEL_BLOCK_MESSAGE: Record<SaleCancelBlock, string> = {
  RETURNED: 'По чеку уже был возврат — удалить его нельзя. Верните оставшийся товар возвратом.',
  DEBT_REPAID:
    'По долгу этого чека уже приносили деньги — удалить его нельзя. Оформите возврат товара.',
};

type SaleWithRelations = Prisma.SaleGetPayload<{ include: typeof saleInclude }>;
type Tx = Prisma.TransactionClient;

/** Оплата, уже сверенная с суммой чека. */
interface CheckedPayment {
  payments: CreateSaleInput['payments'];
  channelNames: Map<string, string>;
  cashReceived: number | null;
  changeGiven: number | null;
  customer: CreateSaleInput['customer'];
  debtAmount: number;
}

/** Всё, что нужно записать чеком: цифры уже проверены. */
interface SaleDraft {
  id: string;
  shiftId: string;
  userId: string;
  products: Map<string, Product>;
  totals: SaleTotals;
  payment: CheckedPayment;
  /** Заказ с сайта, который продаётся этим чеком. */
  orderId?: string;
}

@Injectable()
export class SalesService {
  private readonly logger = new Logger(SalesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly shifts: ShiftsService,
    private readonly settings: SettingsService,
    private readonly channels: PaymentChannelsService,
    private readonly debts: DebtsService,
    private readonly sms: SmsService,
  ) {}

  /**
   * Что мешает удалить чек. Деньги по нему уже двигались — возврат выдан из
   * ящика или должник что-то принёс, — и откатить это молча нельзя.
   */
  private cancelBlock(sale: SaleWithRelations): SaleCancelBlock | null {
    if (sale.canceledAt) return null;
    if (sale.items.some((item) => item.returnedQuantity > 0)) return 'RETURNED';
    if (sale.debt && (sale.debt.paid > 0 || sale.debt.writtenOff > 0)) return 'DEBT_REPAID';
    return null;
  }

  private toDto(sale: SaleWithRelations, role: UserRole): SaleDto {
    const returnedTotal = sale.items.reduce((sum, item) => {
      if (item.returnedQuantity === 0) return sum;
      // Возвращённая сумма считается пропорционально: позиция могла быть
      // возвращена частично, а скидка распределена на всё количество.
      return sum + Math.round((item.total * item.returnedQuantity) / item.quantity);
    }, 0);
    const sms = sale.smsMessages[0];

    const dto: SaleDto = {
      id: sale.id,
      number: sale.number,
      shiftId: sale.shiftId,
      cashierId: sale.cashierId,
      cashierName: sale.cashier.fullName,
      items: sale.items.map((item) => saleItemToDto(item, role)),
      // Наличные, безнал, долг — в том же порядке, что на кассе.
      payments: [...sale.payments].sort(byPaymentOrder).map((payment) => ({
        method: payment.method as PaymentMethod,
        amount: payment.amount,
        channelId: payment.channelId,
        channelName: payment.channelName,
      })),
      subtotal: sale.subtotal,
      discount: sale.itemDiscount + sale.orderDiscount,
      total: sale.total,
      cashReceived: sale.cashReceived,
      changeGiven: sale.changeGiven,
      returnedTotal,
      debt: sale.debt
        ? {
            id: sale.debt.id,
            customerName: sale.debt.customerName,
            customerPhone: sale.debt.customerPhone,
            dueDate: sale.debt.dueDate?.toISOString().slice(0, 10) ?? null,
          }
        : null,
      createdAt: sale.createdAt.toISOString(),
      canceledAt: sale.canceledAt?.toISOString() ?? null,
      canceledByName: sale.canceledByName,
      cancelBlock: this.cancelBlock(sale),
      orderId: sale.orderId,
      orderNumber: sale.order?.number ?? null,
      coverPhotoId: coverPhotoId(sale.items),
      sms: sms ? { phone: sms.phone, status: sms.status as SmsStatus, error: sms.error } : null,
    };

    if (role === 'OWNER') {
      dto.profit = sale.profit;
    }

    return dto;
  }

  private loadRow(id: string): Promise<SaleWithRelations | null> {
    return this.prisma.sale.findUnique({ where: { id }, include: saleInclude });
  }

  private async loadSale(id: string, role: UserRole): Promise<SaleDto | null> {
    const sale = await this.loadRow(id);
    return sale ? this.toDto(sale, role) : null;
  }

  /**
   * Сверяет оплату с суммой чека: сумма оплат, банк безнала, срок долга,
   * полученные наличные. Общая для кассы и для продажи заказа с сайта.
   */
  private async checkPayment(
    input: Pick<CreateSaleInput, 'payments' | 'cashReceived' | 'customer'>,
    total: number,
  ): Promise<CheckedPayment> {
    const paymentsTotal = input.payments.reduce((sum, payment) => sum + payment.amount, 0);
    if (paymentsTotal !== total) {
      throw new BadRequestException(
        `Сумма оплат ${formatMoney(paymentsTotal)} не совпадает с чеком ${formatMoney(total)}`,
      );
    }

    const channelNames = await this.channels.resolveForSale(
      input.payments.flatMap((payment) => (payment.channelId ? [payment.channelId] : [])),
    );

    const debtAmount = input.payments.find((payment) => payment.method === 'DEBT')?.amount ?? 0;
    if (input.customer?.dueDate && input.customer.dueDate < localToday()) {
      throw new BadRequestException('Срок возврата долга не может быть в прошлом');
    }

    const cashDue = input.payments.find((payment) => payment.method === 'CASH')?.amount ?? 0;
    let changeGiven: number | null = null;
    if (input.cashReceived !== undefined) {
      if (input.cashReceived < cashDue) {
        throw new BadRequestException('Полученных наличных меньше, чем нужно оплатить');
      }
      changeGiven = input.cashReceived - cashDue;
    }

    return {
      payments: input.payments,
      channelNames,
      cashReceived: input.cashReceived ?? null,
      changeGiven,
      customer: input.customer,
      debtAmount,
    };
  }

  /**
   * Записывает чек: позиции, оплаты, списание со склада и долг — в одной
   * транзакции с тем, что её вызвало.
   */
  private async writeSale(
    tx: Tx,
    draft: SaleDraft,
    stockChanges: StockChangedPayload[],
  ): Promise<SaleWithRelations> {
    const { totals, payment, products } = draft;

    const created = await tx.sale.create({
      data: {
        id: draft.id,
        shiftId: draft.shiftId,
        cashierId: draft.userId,
        subtotal: totals.subtotal,
        itemDiscount: totals.itemDiscountTotal,
        orderDiscount: totals.orderDiscount,
        total: totals.total,
        profit: totals.profit ?? 0,
        cashReceived: payment.cashReceived,
        changeGiven: payment.changeGiven,
        orderId: draft.orderId ?? null,
        items: {
          create: totals.lines.map((line) => {
            const product = products.get(line.productId)!;
            return {
              productId: product.id,
              nameRu: product.nameRu,
              nameTj: product.nameTj,
              barcode: product.barcode,
              unitPrice: line.unitPrice,
              unitCost: product.averageCost,
              quantity: line.quantity,
              discount: line.totalDiscount,
              total: line.netTotal,
            };
          }),
        },
        payments: {
          create: payment.payments.map((item) => ({
            method: item.method,
            amount: item.amount,
            channelId: item.channelId ?? null,
            channelName: item.channelId ? (payment.channelNames.get(item.channelId) ?? null) : null,
          })),
        },
      },
      include: saleInclude,
    });

    // Количество по каждому товару суммируется: один и тот же товар мог
    // попасть в корзину двумя строками, и списать его нужно один раз.
    for (const [productId, quantity] of quantitiesByProduct(totals.lines)) {
      const updated = await tx.product.update({
        where: { id: productId },
        data: { stock: { decrement: quantity } },
        select: { id: true, stock: true },
      });

      await tx.stockMovement.create({
        data: {
          productId,
          kind: 'SALE',
          quantityDelta: -quantity,
          unitCost: products.get(productId)!.averageCost,
          referenceId: created.id,
          stockAfter: updated.stock,
          userId: draft.userId,
        },
      });

      stockChanges.push({ productId, stock: updated.stock, kind: 'SALE' });
    }

    // Долг пишется в той же транзакции, что и чек: чек «в долг» без
    // записи о должнике — деньги, которые никто не вернёт.
    if (payment.debtAmount > 0 && payment.customer) {
      await tx.debt.create({
        data: {
          id: randomUUID(),
          saleId: created.id,
          customerName: payment.customer.name,
          customerPhone: payment.customer.phone,
          searchText: buildDebtSearchText({
            customerName: payment.customer.name,
            customerPhone: payment.customer.phone,
          }),
          note: payment.customer.note || null,
          dueDate: payment.customer.dueDate
            ? new Date(`${payment.customer.dueDate}T00:00:00.000Z`)
            : null,
          amount: payment.debtAmount,
          cashierId: draft.userId,
        },
      });
      return tx.sale.findUniqueOrThrow({ where: { id: created.id }, include: saleInclude });
    }

    return created;
  }

  /**
   * После записи чека: предупреждение о минусе на складе, события кассам и
   * смс-чек покупателю. Смс не должна мешать продаже — её сбой только в журнал.
   */
  private async afterSale(
    sale: SaleWithRelations,
    stockChanges: StockChangedPayload[],
    sms: SmsTargetInput | undefined,
  ): Promise<SaleWithRelations> {
    // Остаток уходит в минус, когда товар физически есть, а в базе его нет.
    // Блокировать продажу нельзя — покупатель стоит у кассы; вместо этого
    // расхождение попадает в лог и видно владельцу в истории движения.
    const negative = stockChanges.filter((change) => change.kind === 'SALE' && change.stock < 0);
    if (negative.length > 0) {
      this.logger.warn(
        `Продажа ${sale.number}: остаток ушёл в минус по товарам ${negative
          .map((change) => change.productId)
          .join(', ')}`,
      );
    }

    this.realtime.emit(SocketEvent.STOCK_CHANGED, stockChanges);
    this.realtime.emit(SocketEvent.SALE_CREATED, this.toDto(sale, 'CASHIER'));
    if (sale.debt) await this.debts.broadcast(sale.debt.id);

    if (!sms) return sale;
    try {
      await this.sms.queueReceipt(sale, sms);
      return (await this.loadRow(sale.id)) ?? sale;
    } catch (error) {
      this.logger.error(`Смс-чек по чеку ${sale.number} не поставлен в очередь: ${String(error)}`);
      return sale;
    }
  }

  async create(input: CreateSaleInput, user: { id: string; role: UserRole }): Promise<SaleDto> {
    // Идемпотентность. Кассир мог нажать «оплатить» второй раз после обрыва
    // связи — второй чек создавать нельзя, надо вернуть уже сохранённый.
    const existing = await this.loadSale(input.id, user.role);
    if (existing) return existing;

    const shift = await this.shifts.requireOpenShift(user.id);

    const productIds = [...new Set(input.items.map((item) => item.productId))];
    const products = await this.prisma.product.findMany({ where: { id: { in: productIds } } });
    const productById = new Map(products.map((product) => [product.id, product]));

    for (const id of productIds) {
      if (!productById.has(id)) {
        throw new NotFoundException('Один из товаров больше не существует');
      }
    }

    // Цена проверяется по базе: клиент мог держать вкладку открытой с утра, а
    // владелец за это время переоценил товар.
    for (const item of input.items) {
      const product = productById.get(item.productId)!;
      if (product.price !== item.unitPrice) {
        throw new BadRequestException(
          `Цена «${product.nameRu}» изменилась: теперь ${formatMoney(product.price, {
            withCurrency: true,
          })}. Обновите корзину.`,
        );
      }
    }

    let totals: SaleTotals;
    try {
      totals = calculateSaleTotals(
        input.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discount: item.discount,
          unitCost: productById.get(item.productId)!.averageCost,
        })),
        input.orderDiscount,
      );
    } catch (error) {
      if (error instanceof MoneyError) throw new BadRequestException(error.message);
      throw error;
    }

    await this.assertDiscountAllowed(totals.subtotal, totals.discountTotal, user.role);
    const payment = await this.checkPayment(input, totals.total);

    const stockChanges: StockChangedPayload[] = [];
    const sale = await this.prisma.$transaction((tx) =>
      this.writeSale(
        tx,
        {
          id: input.id,
          shiftId: shift.id,
          userId: user.id,
          products: productById,
          totals,
          payment,
        },
        stockChanges,
      ),
    );

    const final = await this.afterSale(sale, stockChanges, input.sms);
    return this.toDto(final, user.role);
  }

  /**
   * Продажа заказа с сайта.
   *
   * Товары, цены и скидки берутся из заказа: их обещали клиенту, и
   * переоценка в каталоге их не меняет. Бронь снимается и тут же
   * превращается в продажу — в одной транзакции, поэтому остаток в итоге не
   * меняется, а в истории товара видно и то, и другое.
   *
   * Скидка кассиру здесь не ограничивается: её одобрили, когда заказ
   * вносили, — и проверили тогда же по правам того, кто вносил.
   */
  async sellOrder(
    orderId: string,
    input: SellOrderInput,
    user: { id: string; role: UserRole },
  ): Promise<SaleDto> {
    // Повтор после обрыва связи: чек уже есть — вернуть его.
    const existing = await this.loadRow(input.id);
    if (existing) {
      if (existing.orderId !== orderId) {
        throw new BadRequestException('Этот чек относится к другой продаже');
      }
      return this.toDto(existing, user.role);
    }

    const shift = await this.shifts.requireOpenShift(user.id);
    const stockChanges: StockChangedPayload[] = [];

    const sale = await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ status: string }>>`
        SELECT status FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
      if (!locked) throw new NotFoundException('Заказ не найден');
      if (locked.status === 'SOLD') throw new BadRequestException('Заказ уже продан');
      if (locked.status === 'CANCELED') {
        throw new BadRequestException('Заказ удалён — продать его нельзя');
      }

      const order = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { items: true },
      });
      const productIds = [...new Set(order.items.map((item) => item.productId))];
      await lockProducts(tx, productIds);
      const products = await tx.product.findMany({ where: { id: { in: productIds } } });
      const productById = new Map(products.map((product) => [product.id, product]));

      let totals: SaleTotals;
      try {
        totals = calculateSaleTotals(
          order.items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discount: item.discount,
            unitCost: productById.get(item.productId)?.averageCost ?? 0,
          })),
          0,
        );
      } catch (error) {
        if (error instanceof MoneyError) throw new BadRequestException(error.message);
        throw error;
      }
      const payment = await this.checkPayment(input, totals.total);

      // Бронь снимается и сразу становится продажей.
      for (const [productId, quantity] of quantitiesByProduct(order.items)) {
        await moveReservation(
          tx,
          { productId, delta: -quantity, orderId, userId: user.id },
          stockChanges,
        );
      }

      const created = await this.writeSale(
        tx,
        {
          id: input.id,
          shiftId: shift.id,
          userId: user.id,
          products: productById,
          totals,
          payment,
          orderId,
        },
        stockChanges,
      );

      await tx.order.update({
        where: { id: orderId },
        data: { status: 'SOLD', soldAt: new Date() },
      });
      return created;
    });

    this.realtime.emit(SocketEvent.ORDER_CHANGED, { orderId });
    const final = await this.afterSale(sale, stockChanges, input.sms);
    return this.toDto(final, user.role);
  }

  /**
   * Не даёт кассиру превысить разрешённую скидку.
   *
   * Владелец ограничением не связан: он и устанавливает потолок.
   */
  async assertDiscountAllowed(
    subtotal: number,
    discountTotal: number,
    role: UserRole,
  ): Promise<void> {
    if (role === 'OWNER' || discountTotal === 0) return;

    const settings = await this.settings.get();
    const maxDiscount = Math.round((subtotal * settings.cashierMaxDiscountBasisPoints) / 10_000);

    if (discountTotal > maxDiscount) {
      throw new ForbiddenException(
        `Скидка больше разрешённой: максимум ${
          settings.cashierMaxDiscountBasisPoints / 100
        } % (${formatMoney(maxDiscount, { withCurrency: true })})`,
      );
    }
  }

  async findById(id: string, role: UserRole): Promise<SaleDto> {
    const sale = await this.loadSale(id, role);
    if (!sale) throw new NotFoundException('Чек не найден');
    return sale;
  }

  async findByNumber(number: number, role: UserRole): Promise<SaleDto> {
    const sale = await this.prisma.sale.findUnique({ where: { number }, include: saleInclude });
    if (!sale) throw new NotFoundException(`Чек № ${number} не найден`);
    return this.toDto(sale, role);
  }

  /** Условия отбора чеков — общие для списка и итога над ним. */
  private buildWhere(
    user: { id: string; role: UserRole },
    options: SalesFilter,
  ): Prisma.SaleWhereInput {
    const where: Prisma.SaleWhereInput = {};

    // Ограничение кассира стоит отдельно от фильтра по смене: иначе чужие
    // чеки открывались бы подстановкой идентификатора чужой смены.
    if (user.role === 'CASHIER') {
      where.cashierId = user.id;
    }
    if (options.shiftId) {
      where.shiftId = options.shiftId;
    }
    // Период — местные сутки по Душанбе, как в отчётах: окно «продажи дня»
    // открывается по клику на столбец графика.
    if (options.from && options.to) {
      const { start, end } = resolvePeriod(options.from, options.to);
      where.createdAt = { gte: start, lt: end };
    }

    if (options.search) {
      const asNumber = Number(options.search.replace(/\D/g, ''));
      if (Number.isFinite(asNumber) && asNumber > 0) {
        where.number = asNumber;
      }
    }

    // Чек со смешанной оплатой попадает в каждый свой способ: «наличные +
    // долг» найдётся и среди наличных, и среди долгов.
    if (options.method) {
      where.payments = {
        some: {
          method: options.method,
          ...(options.channelId ? { channelId: options.channelId } : {}),
        },
      };
    }

    return where;
  }

  /**
   * Порядок истории: свежие сверху. Номер — второй ключ: у двух чеков одной
   * миллисекунды страницы иначе могли бы поменять их местами и показать
   * один чек дважды.
   */
  private readonly listOrder: Prisma.SaleOrderByWithRelationInput[] = [
    { createdAt: 'desc' },
    { number: 'desc' },
  ];

  /**
   * Список целиком, без страниц — для окон отчётов («продажи дня»). Кассир
   * видит только свои чеки, владелец — все.
   */
  async list(user: { id: string; role: UserRole }, options: SalesFilter = {}): Promise<SaleDto[]> {
    const filtered = Boolean(options.from || options.method);
    const sales = await this.prisma.sale.findMany({
      where: this.buildWhere(user, options),
      include: saleInclude,
      orderBy: this.listOrder,
      // За день чеков бывает больше полусотни, а окно дня должно показать все.
      // Под фильтром — до 200 последних; сколько их всего, говорит итог.
      take: options.limit ?? (filtered ? 200 : 50),
    });

    return sales.map((sale) => this.toDto(sale, user.role));
  }

  /** История продаж по страницам: доступны все чеки, а не только последние. */
  async listPage(
    user: { id: string; role: UserRole },
    options: SalesFilter,
    page: number,
    pageSize: number,
  ): Promise<Paged<SaleDto>> {
    const where = this.buildWhere(user, options);
    const [total, sales] = await Promise.all([
      this.prisma.sale.count({ where }),
      this.prisma.sale.findMany({
        where,
        include: saleInclude,
        orderBy: this.listOrder,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { items: sales.map((sale) => this.toDto(sale, user.role)), total, page, pageSize };
  }

  /** Сколько чеков под фильтром и на какую сумму — без ограничения списка. */
  async summary(
    user: { id: string; role: UserRole },
    options: SalesFilter = {},
  ): Promise<SalesSummaryDto> {
    const aggregate = await this.prisma.sale.aggregate({
      where: { ...this.buildWhere(user, options), canceledAt: null },
      _sum: { total: true },
      _count: true,
    });
    return { count: aggregate._count, total: aggregate._sum.total ?? 0 };
  }

  /**
   * Удаление чека владельцем.
   *
   * Чек не стирается: он остаётся в истории с отметкой, кто и когда его
   * удалил, а в деньгах его больше нет — смена, отчёты и итоги считают
   * только неудалённые чеки. Товар возвращается на склад движением CANCEL,
   * долг по чеку закрывается.
   *
   * Чек заказа с сайта отменяет продажу, а не сам заказ: заказ снова
   * становится новым, и товар остаётся за ним в брони — продажу можно
   * провести заново, например с другой оплатой.
   *
   * Строка чека (и долга, и заказа) блокируется на время записи: удаление и
   * параллельный возврат или погашение не проскочат вместе — второй увидит
   * результат первого и откажет.
   *
   * Повторный вызов для уже удалённого чека ничего не меняет и возвращает
   * чек как есть: второе нажатие после обрыва связи не вернёт товар дважды.
   */
  async cancel(id: string, user: { id: string; role: UserRole }): Promise<SaleDto> {
    const actor = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { fullName: true },
    });
    const stockChanges: StockChangedPayload[] = [];

    const outcome = await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ canceledAt: Date | null }>>`
        SELECT "canceledAt" FROM sales WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked) throw new NotFoundException('Чек не найден');
      if (locked.canceledAt) {
        return { canceled: false, debtId: null as string | null, orderId: null as string | null };
      }

      const sale = await tx.sale.findUniqueOrThrow({
        where: { id },
        include: {
          items: true,
          debt: { select: { id: true } },
          _count: { select: { returns: true } },
        },
      });
      if (sale._count.returns > 0 || sale.items.some((item) => item.returnedQuantity > 0)) {
        throw new BadRequestException(CANCEL_BLOCK_MESSAGE.RETURNED);
      }
      if (sale.debt) {
        const [debt] = await tx.$queryRaw<Array<{ paid: number; writtenOff: number }>>`
          SELECT paid, "writtenOff" FROM debts WHERE id = ${sale.debt.id}::uuid FOR UPDATE`;
        if (debt && (debt.paid > 0 || debt.writtenOff > 0)) {
          throw new BadRequestException(CANCEL_BLOCK_MESSAGE.DEBT_REPAID);
        }
      }

      const now = new Date();
      await tx.sale.update({
        where: { id },
        data: { canceledAt: now, canceledById: user.id, canceledByName: actor?.fullName ?? null },
      });

      // Один товар мог стоять в чеке двумя строками — на склад он
      // возвращается одним движением, как и списывался.
      const byProduct = new Map<string, { quantity: number; unitCost: number }>();
      for (const item of sale.items) {
        const current = byProduct.get(item.productId);
        byProduct.set(item.productId, {
          quantity: (current?.quantity ?? 0) + item.quantity,
          unitCost: current?.unitCost ?? item.unitCost,
        });
      }
      for (const [productId, { quantity, unitCost }] of byProduct) {
        const updated = await tx.product.update({
          where: { id: productId },
          data: { stock: { increment: quantity } },
          select: { id: true, stock: true },
        });
        await tx.stockMovement.create({
          data: {
            productId,
            kind: 'CANCEL',
            quantityDelta: quantity,
            unitCost,
            referenceId: sale.id,
            stockAfter: updated.stock,
            userId: user.id,
          },
        });
        stockChanges.push({ productId, stock: updated.stock, kind: 'CANCEL' });
      }

      // Долг по удалённому чеку больше никто не должен.
      if (sale.debt) {
        await tx.debt.update({ where: { id: sale.debt.id }, data: { closedAt: now } });
      }

      // Заказ с сайта снова ждёт продажи, товар — снова в брони за ним.
      let orderId: string | null = null;
      if (sale.orderId) {
        const [order] = await tx.$queryRaw<Array<{ status: string }>>`
          SELECT status FROM orders WHERE id = ${sale.orderId}::uuid FOR UPDATE`;
        if (order?.status === 'SOLD') {
          const items = await tx.orderItem.findMany({ where: { orderId: sale.orderId } });
          for (const [productId, quantity] of quantitiesByProduct(items)) {
            await moveReservation(
              tx,
              { productId, delta: quantity, orderId: sale.orderId, userId: user.id },
              stockChanges,
            );
          }
          await tx.order.update({
            where: { id: sale.orderId },
            data: { status: 'NEW', soldAt: null },
          });
          orderId = sale.orderId;
        }
      }
      return { canceled: true, debtId: sale.debt?.id ?? null, orderId };
    });

    const sale = await this.prisma.sale.findUniqueOrThrow({ where: { id }, include: saleInclude });
    if (outcome.canceled) {
      this.logger.log(`Чек ${sale.number} удалён: ${actor?.fullName ?? user.id}`);
      this.realtime.emit(SocketEvent.STOCK_CHANGED, stockChanges);
      this.realtime.emit(SocketEvent.SALE_CANCELED, this.toDto(sale, 'CASHIER'));
      if (outcome.debtId) await this.debts.broadcast(outcome.debtId);
      if (outcome.orderId)
        this.realtime.emit(SocketEvent.ORDER_CHANGED, { orderId: outcome.orderId });
    }
    return this.toDto(sale, user.role);
  }
}
