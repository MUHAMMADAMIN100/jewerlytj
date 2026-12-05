import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  SocketEvent,
  formatMoney,
  normalizeForSearch,
  type ExpenseCategoryCode,
  type ExpenseCategoryDto,
  type ExpenseCategoryInput,
  type ExpenseDto,
  type ExpenseInput,
  type ExpenseListDto,
  type ExpenseQuery,
  type ExpenseUpdateInput,
} from '@chrono/shared';
import type { RequestUser } from '../common/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { localToday } from '../reports/period';
import { ShiftsService } from '../shifts/shifts.service';

const expenseInclude = {
  category: true,
  shift: { select: { number: true } },
} satisfies Prisma.ExpenseInclude;

type ExpenseRow = Prisma.ExpenseGetPayload<{ include: typeof expenseInclude }>;
type Tx = Prisma.TransactionClient;

/** Местная дата вида 2026-10-02 → значение колонки DATE (полночь UTC). */
function toDateColumn(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Дата из колонки DATE — это полночь UTC, берётся только сама дата. */
function fromDateColumn(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/**
 * Проверяет дату расхода, поставленную владельцем.
 *
 * Не в будущем и не раньше чем за 30 дней: дальше месяца назад расход не
 * видно ни в списке («Месяц» — последний период), ни в отчётах, и записанный
 * туда он бы просто потерялся.
 */
function assertSpentOnAllowed(spentOn: string, today: string): void {
  if (spentOn > today) throw new BadRequestException('Дата расхода ещё не наступила');
  const earliest = new Date(Date.parse(`${today}T00:00:00.000Z`) - 29 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  if (spentOn < earliest) {
    throw new BadRequestException('Задним числом — не раньше чем за 30 дней');
  }
}

function categoryToDto(category: {
  id: string;
  code: string | null;
  name: string;
}): ExpenseCategoryDto {
  return {
    id: category.id,
    code: category.code as ExpenseCategoryCode | null,
    name: category.name,
  };
}

/** Из ящика нельзя выдать больше, чем в нём лежит по расчёту. */
function assertCashEnough(amount: number, expectedCash: number): void {
  if (amount > expectedCash) {
    const left = formatMoney(Math.max(expectedCash, 0), { withCurrency: true });
    throw new BadRequestException(`В кассе по расчёту только ${left}`);
  }
}

/**
 * Расходы магазина: аренда, зарплата, доставка и прочее.
 *
 * Записывают владелец и кассир, правит и удаляет только владелец. Расход
 * «из кассы» выдан наличными из ящика открытой смены того, кто его записал,
 * и уменьшает её «Должно быть в кассе». Удалённый расход остаётся в базе с
 * отметкой, кто и когда удалил, но ни в какие суммы не входит.
 */
@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly shifts: ShiftsService,
  ) {}

  private toDto(expense: ExpenseRow): ExpenseDto {
    return {
      id: expense.id,
      number: expense.number,
      amount: expense.amount,
      category: categoryToDto(expense.category),
      comment: expense.comment,
      spentOn: fromDateColumn(expense.spentOn),
      shiftId: expense.shiftId,
      shiftNumber: expense.shift?.number ?? null,
      createdByName: expense.createdByName,
      createdAt: expense.createdAt.toISOString(),
      updatedAt: expense.updatedAt.toISOString(),
      deletedAt: expense.deletedAt?.toISOString() ?? null,
      deletedByName: expense.deletedByName,
    };
  }

  /** Имя из базы, а не из токена: токен помнит имя на момент входа. */
  private async actorName(id: string): Promise<string> {
    const user = await this.prisma.user.findUnique({ where: { id }, select: { fullName: true } });
    return user?.fullName ?? '';
  }

  private announce(expense: { id: string; shiftId: string | null }): void {
    this.realtime.emit(SocketEvent.EXPENSE_CHANGED, {
      expenseId: expense.id,
      shiftId: expense.shiftId,
    });
  }

  private async requireCategory(id: string): Promise<void> {
    const found = await this.prisma.expenseCategory.count({ where: { id } });
    if (found === 0) throw new NotFoundException('Статья расходов не найдена. Обновите страницу.');
  }

  /** Блокирует строку расхода и проверяет, что он не удалён. */
  private async lockActive(tx: Tx, id: string, deletedMessage: string) {
    const [locked] = await tx.$queryRaw<
      Array<{ amount: number; spentOn: Date; shiftId: string | null; deletedAt: Date | null }>
    >`SELECT amount, "spentOn", "shiftId", "deletedAt" FROM expenses
      WHERE id = ${id}::uuid FOR UPDATE`;
    if (!locked) throw new NotFoundException('Расход не найден');
    if (locked.deletedAt) throw new BadRequestException(deletedMessage);
    return locked;
  }

  async list(query: ExpenseQuery, user: RequestUser): Promise<ExpenseListDto> {
    const isOwner = user.role === 'OWNER';
    if (query.status === 'DELETED' && !isOwner) {
      throw new ForbiddenException('Удалённые расходы видит только владелец');
    }

    // Кассир видит только свои расходы, владелец — все.
    const scope: Prisma.ExpenseWhereInput = {
      ...(isOwner ? {} : { createdById: user.id }),
      ...(query.from && query.to
        ? { spentOn: { gte: toDateColumn(query.from), lte: toDateColumn(query.to) } }
        : {}),
    };
    const where: Prisma.ExpenseWhereInput = {
      ...scope,
      deletedAt: query.status === 'DELETED' ? { not: null } : null,
    };

    const [rows, sum, active, deleted] = await Promise.all([
      this.prisma.expense.findMany({
        where,
        include: expenseInclude,
        // Действующие — по дате расхода, свежие сверху; удалённые — по
        // времени удаления.
        orderBy:
          query.status === 'DELETED'
            ? [{ deletedAt: 'desc' }, { number: 'desc' }]
            : [{ spentOn: 'desc' }, { number: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.expense.aggregate({ where, _sum: { amount: true } }),
      this.prisma.expense.count({ where: { ...scope, deletedAt: null } }),
      isOwner ? this.prisma.expense.count({ where: { ...scope, deletedAt: { not: null } } }) : 0,
    ]);

    return {
      items: rows.map((row) => this.toDto(row)),
      total: query.status === 'DELETED' ? deleted : active,
      page: query.page,
      pageSize: query.pageSize,
      sum: sum._sum.amount ?? 0,
      counts: { ACTIVE: active, DELETED: deleted },
    };
  }

  /** Расход, уже записанный с этим ключом, — повтор после обрыва связи. */
  private async findRepeat(id: string, user: RequestUser): Promise<ExpenseDto | null> {
    const existing = await this.prisma.expense.findUnique({
      where: { id },
      include: expenseInclude,
    });
    if (!existing) return null;
    if (existing.createdById !== user.id) {
      throw new BadRequestException('Расход с этим ключом записал другой сотрудник');
    }
    return this.toDto(existing);
  }

  async create(input: ExpenseInput, user: RequestUser): Promise<ExpenseDto> {
    // Ответ мог потеряться по дороге, и касса шлёт запрос ещё раз: деньги из
    // ящика выданы один раз — и записываются один раз.
    const repeat = await this.findRepeat(input.id, user);
    if (repeat) return repeat;

    const today = localToday();
    const spentOn = input.spentOn ?? today;
    if (spentOn !== today) {
      if (user.role !== 'OWNER') {
        throw new ForbiddenException('Другую дату расхода ставит только владелец');
      }
      if (input.fromCash) {
        throw new BadRequestException('Расход из кассы записывается только сегодняшним днём');
      }
      assertSpentOnAllowed(spentOn, today);
    }
    await this.requireCategory(input.categoryId);
    const shift = input.fromCash ? await this.shifts.requireOpenShift(user.id) : null;
    const createdByName = await this.actorName(user.id);

    let expense: ExpenseRow;
    try {
      expense = await this.prisma.$transaction(async (tx) => {
        if (shift) {
          const drawer = await this.shifts.lockDrawer(tx, shift.id);
          // Смену могли закрыть, пока заполняли форму.
          if (drawer.closed) throw new BadRequestException('Смена не открыта');
          assertCashEnough(input.amount, drawer.expectedCash);
        }
        return tx.expense.create({
          data: {
            id: input.id,
            amount: input.amount,
            categoryId: input.categoryId,
            comment: input.comment || null,
            spentOn: toDateColumn(spentOn),
            shiftId: shift?.id ?? null,
            createdById: user.id,
            createdByName,
          },
          include: expenseInclude,
        });
      });
    } catch (error) {
      // Повтор пришёл, пока первый запрос ещё записывал расход.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const repeated = await this.findRepeat(input.id, user);
        if (repeated) return repeated;
      }
      throw error;
    }

    this.announce(expense);
    return this.toDto(expense);
  }

  /**
   * Правка владельцем. Источник денег не меняется. У расхода из кассы не
   * меняется и дата: деньги вынуты из ящика в день смены. Прибавить к нему
   * можно не больше, чем осталось в ящике, пока смена открыта; закрытую
   * смену уже пересчитали, и правка лишь исправляет запись.
   */
  async update(id: string, input: ExpenseUpdateInput): Promise<ExpenseDto> {
    await this.requireCategory(input.categoryId);

    const expense = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockActive(tx, id, 'Удалённый расход менять нельзя');
      const currentDate = fromDateColumn(current.spentOn);
      const spentOn = input.spentOn ?? currentDate;

      if (current.shiftId) {
        if (spentOn !== currentDate) {
          throw new BadRequestException('Дату расхода из кассы менять нельзя');
        }
        const extra = input.amount - current.amount;
        if (extra > 0) {
          const drawer = await this.shifts.lockDrawer(tx, current.shiftId);
          if (!drawer.closed) assertCashEnough(extra, drawer.expectedCash);
        }
      } else if (spentOn !== currentDate) {
        // Старый расход можно поправить, не трогая дату; новую дату — по
        // тем же правилам, что при записи.
        assertSpentOnAllowed(spentOn, localToday());
      }

      return tx.expense.update({
        where: { id },
        data: {
          amount: input.amount,
          categoryId: input.categoryId,
          comment: input.comment || null,
          spentOn: toDateColumn(spentOn),
        },
        include: expenseInclude,
      });
    });

    this.announce(expense);
    return this.toDto(expense);
  }

  /** Удаление владельцем: расход уходит на вкладку «Удалённые». */
  async remove(id: string, user: RequestUser): Promise<ExpenseDto> {
    const deletedByName = await this.actorName(user.id);

    const expense = await this.prisma.$transaction(async (tx) => {
      await this.lockActive(tx, id, 'Расход уже удалён');
      return tx.expense.update({
        where: { id },
        data: { deletedAt: new Date(), deletedById: user.id, deletedByName },
        include: expenseInclude,
      });
    });

    this.announce(expense);
    return this.toDto(expense);
  }

  /** Готовые статьи по порядку, свои — после них по алфавиту, «Прочее» — последним. */
  async categories(): Promise<ExpenseCategoryDto[]> {
    const rows = await this.prisma.expenseCategory.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map(categoryToDto);
  }

  /**
   * Своя статья владельца. Название уникально без учёта регистра; сравнение
   * идёт в JavaScript по той же причине, что у способов оплаты: в базе с
   * локалью C кириллица по регистру не сворачивается.
   */
  async createCategory(input: ExpenseCategoryInput): Promise<ExpenseCategoryDto> {
    const wanted = normalizeForSearch(input.name);
    const existing = await this.prisma.expenseCategory.findMany();
    const taken = existing.find((category) => normalizeForSearch(category.name) === wanted);
    if (taken) throw new ConflictException(`Статья «${taken.name}» уже есть`);

    try {
      const created = await this.prisma.expenseCategory.create({ data: { name: input.name } });
      return categoryToDto(created);
    } catch (error) {
      // Та же статья, добавленная в ту же секунду с другого устройства.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(`Статья «${input.name}» уже есть`);
      }
      throw error;
    }
  }
}
