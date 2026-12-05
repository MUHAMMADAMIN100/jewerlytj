import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { SocketEvent, type ShiftDto, type UserRole } from '@chrono/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentChannelsService } from '../payment-channels/payment-channels.service';
import { RealtimeService } from '../realtime/realtime.service';
import { expectedCashOf } from './expected-cash';

@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly channels: PaymentChannelsService,
  ) {}

  /**
   * Собирает итоги смены из продаж и возвратов.
   *
   * Считается запросами к базе, а не накопительными полями в таблице смены:
   * накопители рассинхронизируются при любой правке задним числом, а агрегат
   * по индексу на shiftId стоит дёшево.
   */
  private async buildDto(shiftId: string, role: UserRole): Promise<ShiftDto> {
    const shift = await this.prisma.shift.findUnique({
      where: { id: shiftId },
      include: { cashier: { select: { fullName: true } } },
    });
    if (!shift) throw new NotFoundException('Смена не найдена');

    const [saleAggregate, payments, returnAggregate, repaid, expenses] = await Promise.all([
      // Удалённые чеки в итоги смены не входят: денег по ним в ящике нет.
      this.prisma.sale.aggregate({
        where: { shiftId, canceledAt: null },
        _sum: { total: true, profit: true, itemDiscount: true, orderDiscount: true },
        _count: true,
      }),
      this.channels.breakdown({ sale: { shiftId, canceledAt: null } }),
      this.prisma.return.aggregate({
        where: { shiftId },
        _sum: { total: true, profitReversed: true, debtWrittenOff: true },
      }),
      this.channels.debtRepayments({ shiftId }),
      // Удалённый владельцем расход в кассе смены больше не считается.
      this.prisma.expense.aggregate({
        where: { shiftId, deletedAt: null },
        _sum: { amount: true },
        _count: true,
      }),
    ]);

    const cashTotal = payments.cash;
    const returnsTotal = returnAggregate._sum.total ?? 0;
    const returnsDebtWrittenOff = returnAggregate._sum.debtWrittenOff ?? 0;
    const expensesCash = expenses._sum.amount ?? 0;

    const dto: ShiftDto = {
      id: shift.id,
      number: shift.number,
      cashierId: shift.cashierId,
      cashierName: shift.cashier.fullName,
      openedAt: shift.openedAt.toISOString(),
      closedAt: shift.closedAt?.toISOString() ?? null,
      openingCash: shift.openingCash,
      countedCash: shift.countedCash,
      expectedCash: expectedCashOf({
        openingCash: shift.openingCash,
        cashSales: cashTotal,
        debtRepaidCash: repaid.cash,
        returnsTotal,
        returnsDebtWrittenOff,
        expensesCash,
      }),
      salesTotal: saleAggregate._sum.total ?? 0,
      salesCount: saleAggregate._count,
      returnsTotal,
      cashTotal,
      cashlessTotal: payments.cashless,
      cashlessByChannel: payments.byChannel,
      discountTotal:
        (saleAggregate._sum.itemDiscount ?? 0) + (saleAggregate._sum.orderDiscount ?? 0),
      debtIssued: payments.debt,
      debtRepaidCash: repaid.cash,
      debtRepaidCashless: repaid.cashless,
      debtRepaidCount: repaid.count,
      debtRepaidByChannel: repaid.byChannel,
      returnsDebtWrittenOff,
      expensesCash,
      expensesCashCount: expenses._count,
      note: shift.note,
    };

    if (role === 'OWNER') {
      dto.profit = (saleAggregate._sum.profit ?? 0) - (returnAggregate._sum.profitReversed ?? 0);
    }

    return dto;
  }

  /** Открытая смена кассира или null. Кассе нужна на каждом экране. */
  async current(userId: string, role: UserRole): Promise<ShiftDto | null> {
    const shift = await this.prisma.shift.findFirst({
      where: { cashierId: userId, closedAt: null },
      orderBy: { openedAt: 'desc' },
    });
    if (!shift) return null;
    return this.buildDto(shift.id, role);
  }

  /**
   * Находит смену, в которую нужно записать продажу.
   *
   * Продажа без открытой смены запрещена: иначе выручку не с чем сверять при
   * пересчёте денег в ящике.
   */
  async requireOpenShift(userId: string): Promise<{ id: string }> {
    const shift = await this.prisma.shift.findFirst({
      where: { cashierId: userId, closedAt: null },
      orderBy: { openedAt: 'desc' },
      select: { id: true },
    });
    if (!shift) {
      throw new BadRequestException('Смена не открыта');
    }
    return shift;
  }

  /**
   * Блокирует строку смены до конца транзакции и считает наличные в ящике.
   *
   * По этой сумме проверяется расход «из кассы»: пока строка заблокирована,
   * второй расход той же смены ждёт, и вдвоём они не выдадут больше, чем
   * лежит в ящике. Закрытие смены тоже ждёт. Всё читается через ту же
   * транзакцию, что и блокирует.
   */
  async lockDrawer(
    tx: Prisma.TransactionClient,
    shiftId: string,
  ): Promise<{ closed: boolean; expectedCash: number }> {
    const [shift] = await tx.$queryRaw<Array<{ openingCash: number; closedAt: Date | null }>>`
      SELECT "openingCash", "closedAt" FROM shifts WHERE id = ${shiftId}::uuid FOR UPDATE`;
    if (!shift) throw new NotFoundException('Смена не найдена');

    const cash = await tx.payment.aggregate({
      where: { method: 'CASH', sale: { shiftId, canceledAt: null } },
      _sum: { amount: true },
    });
    const repaid = await tx.debtPayment.aggregate({
      where: { shiftId, method: 'CASH' },
      _sum: { amount: true },
    });
    const returns = await tx.return.aggregate({
      where: { shiftId },
      _sum: { total: true, debtWrittenOff: true },
    });
    const expenses = await tx.expense.aggregate({
      where: { shiftId, deletedAt: null },
      _sum: { amount: true },
    });

    return {
      closed: shift.closedAt !== null,
      expectedCash: expectedCashOf({
        openingCash: shift.openingCash,
        cashSales: cash._sum.amount ?? 0,
        debtRepaidCash: repaid._sum.amount ?? 0,
        returnsTotal: returns._sum.total ?? 0,
        returnsDebtWrittenOff: returns._sum.debtWrittenOff ?? 0,
        expensesCash: expenses._sum.amount ?? 0,
      }),
    };
  }

  async open(userId: string, openingCash: number, role: UserRole): Promise<ShiftDto> {
    const existing = await this.prisma.shift.findFirst({
      where: { cashierId: userId, closedAt: null },
    });
    if (existing) {
      throw new BadRequestException('У вас уже открыта смена');
    }

    const shift = await this.prisma.shift.create({
      data: { cashierId: userId, openingCash },
    });

    const dto = await this.buildDto(shift.id, role);
    this.realtime.emit(SocketEvent.SHIFT_OPENED, dto);
    return dto;
  }

  async close(
    userId: string,
    countedCash: number,
    note: string | undefined,
    role: UserRole,
  ): Promise<ShiftDto> {
    const shift = await this.prisma.shift.findFirst({
      where: { cashierId: userId, closedAt: null },
      orderBy: { openedAt: 'desc' },
    });
    if (!shift) {
      throw new BadRequestException('Открытой смены нет');
    }

    await this.prisma.shift.update({
      where: { id: shift.id },
      data: { closedAt: new Date(), countedCash, note: note ?? null },
    });

    const dto = await this.buildDto(shift.id, role);
    this.realtime.emit(SocketEvent.SHIFT_CLOSED, dto);
    return dto;
  }

  /** Смена по идентификатору. Кассиру — только своя, чужая выглядит несуществующей. */
  async findById(id: string, user: { id: string; role: UserRole }): Promise<ShiftDto> {
    if (user.role === 'CASHIER') {
      const own = await this.prisma.shift.count({ where: { id, cashierId: user.id } });
      if (own === 0) throw new NotFoundException('Смена не найдена');
    }
    return this.buildDto(id, user.role);
  }

  /** История смен. Кассир видит только свои, владелец — все. */
  async list(user: { id: string; role: UserRole }, limit = 50): Promise<ShiftDto[]> {
    const shifts = await this.prisma.shift.findMany({
      where: user.role === 'OWNER' ? {} : { cashierId: user.id },
      orderBy: { openedAt: 'desc' },
      take: limit,
      select: { id: true },
    });

    return Promise.all(shifts.map((shift) => this.buildDto(shift.id, user.role)));
  }
}
