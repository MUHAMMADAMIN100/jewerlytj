import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  SocketEvent,
  formatMoney,
  normalizeForSearch,
  phoneDigits,
  type DebtDetailsDto,
  type DebtDto,
  type DebtListDto,
  type DebtQuery,
  type DebtStatus,
  type PaymentMethod,
  type RepayDebtInput,
  type UserRole,
} from '@chrono/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { PaymentChannelsService } from '../payment-channels/payment-channels.service';
import { ShiftsService } from '../shifts/shifts.service';
import { localToday } from '../reports/period';
import { byPaymentOrder, saleItemToDto } from '../sales/sale-mappers';

const debtInclude = {
  sale: { select: { number: true, total: true, canceledAt: true } },
  cashier: { select: { fullName: true } },
} satisfies Prisma.DebtInclude;

const debtDetailsInclude = {
  sale: { include: { items: { orderBy: { nameRu: 'asc' } }, payments: true } },
  cashier: { select: { fullName: true } },
  payments: { include: { cashier: { select: { fullName: true } } }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.DebtInclude;

type DebtRow = Prisma.DebtGetPayload<{ include: typeof debtInclude }>;
type DebtDetailsRow = Prisma.DebtGetPayload<{ include: typeof debtDetailsInclude }>;

/** Сколько списков долгов отдаётся за раз. Больше на экране не читают. */
const LIST_LIMIT = 300;

/** Дата из колонки DATE — это полночь UTC, берётся только сама дата. */
function dateOnly(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/**
 * Долги покупателей.
 *
 * Долг — часть чека, оплаченная способом DEBT. Выручка и списание товара
 * случились в момент продажи; здесь только деньги, которые ещё придут.
 * Погашение — отдельная запись в смене того, кто его принял: наличные
 * ложатся в ящик этой смены, безнал — в выписку своего банка.
 */
@Injectable()
export class DebtsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly shifts: ShiftsService,
    private readonly channels: PaymentChannelsService,
  ) {}

  private status(
    debt: { closedAt: Date | null; dueDate: Date | null; sale: { canceledAt: Date | null } },
    today: string,
  ): DebtStatus {
    // Чек удалён — долг отменён, а не погашен: денег за него никто не приносил.
    if (debt.sale.canceledAt) return 'CANCELED';
    if (debt.closedAt) return 'PAID';
    const due = dateOnly(debt.dueDate);
    return due !== null && due < today ? 'OVERDUE' : 'OPEN';
  }

  toDto(debt: DebtRow, today = localToday()): DebtDto {
    return {
      id: debt.id,
      saleId: debt.saleId,
      saleNumber: debt.sale.number,
      customerName: debt.customerName,
      customerPhone: debt.customerPhone,
      note: debt.note,
      dueDate: dateOnly(debt.dueDate),
      saleTotal: debt.sale.total,
      prepaid: debt.sale.total - debt.amount,
      amount: debt.amount,
      paid: debt.paid,
      writtenOff: debt.writtenOff,
      remaining: debt.amount - debt.paid - debt.writtenOff,
      status: this.status(debt, today),
      cashierName: debt.cashier.fullName,
      createdAt: debt.createdAt.toISOString(),
      closedAt: debt.closedAt?.toISOString() ?? null,
    };
  }

  private toDetailsDto(debt: DebtDetailsRow, role: UserRole): DebtDetailsDto {
    return {
      ...this.toDto(debt),
      items: debt.sale.items.map((item) => saleItemToDto(item, role)),
      salePayments: [...debt.sale.payments].sort(byPaymentOrder).map((payment) => ({
        method: payment.method as PaymentMethod,
        amount: payment.amount,
        channelId: payment.channelId,
        channelName: payment.channelName,
      })),
      payments: debt.payments.map((payment) => ({
        id: payment.id,
        amount: payment.amount,
        method: payment.method as 'CASH' | 'CASHLESS',
        channelName: payment.channelName,
        cashierName: payment.cashier.fullName,
        createdAt: payment.createdAt.toISOString(),
      })),
    };
  }

  /** Рассылает свежий долг всем кассам: списки и смена обновятся сами. */
  async broadcast(debtId: string): Promise<void> {
    const debt = await this.prisma.debt.findUnique({ where: { id: debtId }, include: debtInclude });
    if (debt) this.realtime.emit(SocketEvent.DEBT_CHANGED, this.toDto(debt));
  }

  async list(query: DebtQuery): Promise<DebtListDto> {
    const today = localToday();
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    // Долги удалённых чеков не показываются: их больше никто не должен.
    const where: Prisma.DebtWhereInput = { sale: { canceledAt: null } };
    if (query.status === 'open') where.closedAt = null;
    if (query.status === 'paid') where.closedAt = { not: null };
    if (query.status === 'overdue') {
      where.closedAt = null;
      where.dueDate = { lt: todayDate };
    }

    if (query.search) {
      // Поиск по номеру — по цифрам телефона, как бы его ни записали;
      // по имени — по нормализованной строке, без учёта регистра и «ё».
      const digits = phoneDigits(query.search);
      const onlyPhone = /^[\d\s+()-]+$/.test(query.search) && digits.length > 0;
      where.searchText = { contains: onlyPhone ? digits : normalizeForSearch(query.search) };
    }

    // Страница по 10 — для экрана долгов; без номера страницы — первые 300,
    // как раньше.
    const paging: { skip?: number; take: number } = query.page
      ? { skip: (query.page - 1) * query.pageSize, take: query.pageSize }
      : { take: LIST_LIMIT };

    const [debts, total, open, overdue] = await Promise.all([
      this.prisma.debt.findMany({
        where,
        include: debtInclude,
        // Свежие сверху, просроченные подсвечены на экране. Закрытые — по
        // дате закрытия: последний погашенный долг ищут чаще всего. Второй
        // ключ не даёт страницам менять местами долги одной секунды.
        orderBy:
          query.status === 'paid'
            ? [{ closedAt: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }]
            : [{ createdAt: 'desc' }, { id: 'asc' }],
        ...paging,
      }),
      this.prisma.debt.count({ where }),
      this.prisma.debt.aggregate({
        where: { closedAt: null, sale: { canceledAt: null } },
        _sum: { amount: true, paid: true, writtenOff: true },
        _count: true,
      }),
      this.prisma.debt.aggregate({
        where: { closedAt: null, dueDate: { lt: todayDate }, sale: { canceledAt: null } },
        _sum: { amount: true, paid: true, writtenOff: true },
        _count: true,
      }),
    ]);

    const rest = (sum: { amount: number | null; paid: number | null; writtenOff: number | null }) =>
      (sum.amount ?? 0) - (sum.paid ?? 0) - (sum.writtenOff ?? 0);

    return {
      debts: debts.map((debt) => this.toDto(debt, today)),
      total,
      page: query.page ?? 1,
      pageSize: query.page ? query.pageSize : LIST_LIMIT,
      summary: {
        outstanding: rest(open._sum),
        openCount: open._count,
        overdue: rest(overdue._sum),
        overdueCount: overdue._count,
      },
    };
  }

  async findById(id: string, role: UserRole): Promise<DebtDetailsDto> {
    const debt = await this.prisma.debt.findUnique({ where: { id }, include: debtDetailsInclude });
    if (!debt) throw new NotFoundException('Долг не найден');
    return this.toDetailsDto(debt, role);
  }

  /**
   * Принимает погашение.
   *
   * Строка долга блокируется на время записи: две кассы, принимающие деньги
   * от одного должника одновременно, не превысят остаток. Даже если бы
   * превысили — базу защищает ограничение paid + writtenOff ≤ amount.
   */
  async repay(
    debtId: string,
    input: RepayDebtInput,
    user: { id: string; role: UserRole },
  ): Promise<DebtDetailsDto> {
    // Повтор после обрыва связи: оплата уже записана — вернуть долг как есть.
    const existing = await this.prisma.debtPayment.findUnique({ where: { id: input.id } });
    if (existing) {
      if (existing.debtId !== debtId) throw new BadRequestException('Оплата относится к другому долгу');
      return this.findById(debtId, user.role);
    }

    const shift = await this.shifts.requireOpenShift(user.id);
    const channelNames = await this.channels.resolveForSale(input.channelId ? [input.channelId] : []);

    await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<
        Array<{
          amount: number;
          paid: number;
          writtenOff: number;
          closedAt: Date | null;
          canceledAt: Date | null;
        }>
      >`SELECT d.amount, d.paid, d."writtenOff", d."closedAt", s."canceledAt"
         FROM debts d JOIN sales s ON s.id = d."saleId"
         WHERE d.id = ${debtId}::uuid FOR UPDATE OF d`;
      if (!locked) throw new NotFoundException('Долг не найден');
      if (locked.canceledAt) {
        throw new BadRequestException('Чек этого долга удалён — принимать по нему деньги нельзя');
      }

      const remaining = locked.amount - locked.paid - locked.writtenOff;
      if (locked.closedAt || remaining <= 0) {
        throw new BadRequestException('Долг уже погашен');
      }
      if (input.amount > remaining) {
        throw new BadRequestException(
          `Остаток долга ${formatMoney(remaining, { withCurrency: true })} — больше принять нельзя`,
        );
      }

      await tx.debtPayment.create({
        data: {
          id: input.id,
          debtId,
          shiftId: shift.id,
          cashierId: user.id,
          method: input.method,
          amount: input.amount,
          channelId: input.channelId ?? null,
          channelName: input.channelId ? (channelNames.get(input.channelId) ?? null) : null,
        },
      });

      await tx.debt.update({
        where: { id: debtId },
        data: {
          paid: { increment: input.amount },
          ...(input.amount === remaining ? { closedAt: new Date() } : {}),
        },
      });
    });

    await this.broadcast(debtId);
    return this.findById(debtId, user.role);
  }

  /**
   * Списывает часть долга возвратом товара из того же чека. Вызывается
   * внутри транзакции возврата и возвращает, сколько списано: остальное
   * возврата выдаётся наличными.
   */
  async writeOffByReturn(
    tx: Prisma.TransactionClient,
    saleId: string,
    refund: number,
  ): Promise<{ debtId: string; writtenOff: number } | null> {
    const [locked] = await tx.$queryRaw<
      Array<{ id: string; amount: number; paid: number; writtenOff: number }>
    >`SELECT id, amount, paid, "writtenOff" FROM debts WHERE "saleId" = ${saleId}::uuid FOR UPDATE`;
    if (!locked) return null;

    const remaining = locked.amount - locked.paid - locked.writtenOff;
    const writtenOff = Math.min(refund, Math.max(0, remaining));
    if (writtenOff === 0) return { debtId: locked.id, writtenOff: 0 };

    await tx.debt.update({
      where: { id: locked.id },
      data: {
        writtenOff: { increment: writtenOff },
        ...(writtenOff === remaining ? { closedAt: new Date() } : {}),
      },
    });
    return { debtId: locked.id, writtenOff };
  }
}
