import { Injectable } from '@nestjs/common';
import type {
  Diram,
  ExpenseCategoryCode,
  ExpenseSummary,
  PaymentBreakdown,
  ReportQuery,
} from '@chrono/shared';
import { PaymentChannelsService } from '../payment-channels/payment-channels.service';
import { PrismaService } from '../prisma/prisma.service';
import { resolvePeriod, TZ_OFFSET_MINUTES } from './period';

export interface ReportSummary {
  revenue: Diram;
  /** Прибыль с продаж: выручка минус закупочная цена проданного. */
  profit: Diram;
  /** Расходы магазина за период — по дате расхода, а не записи. */
  expenses: ExpenseSummary;
  /** Прибыль с продаж минус расходы. Может быть меньше нуля. */
  netProfit: Diram;
  salesCount: number;
  averageCheck: Diram;
  returnsTotal: Diram;
  returnsCount: number;
  discountTotal: Diram;
  payments: PaymentBreakdown;
  /** Погашения долгов за период: деньги, пришедшие за прошлые продажи. */
  debtRepaid: { cash: Diram; cashless: Diram; count: number };
  /** Сколько покупатели должны сейчас, на момент отчёта. */
  debtOutstanding: Diram;
  /** Продано заказов с сайта за период и на какую сумму. Входят в выручку. */
  siteOrders: { count: number; total: Diram };
}

export interface DailyPoint {
  date: string;
  revenue: Diram;
  profit: Diram;
  salesCount: number;
}

export interface TopProduct {
  productId: string;
  nameRu: string;
  quantity: number;
  revenue: Diram;
  profit: Diram;
}

export interface CashierStat {
  cashierId: string;
  cashierName: string;
  salesCount: number;
  revenue: Diram;
  discountTotal: Diram;
  /** Возвраты, которые оформил этот кассир. */
  returnsTotal: Diram;
  returnsCount: number;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly channels: PaymentChannelsService,
  ) {}

  /** Превращает пару дат в границы запроса с учётом местного времени. */
  private range(query: ReportQuery): { start: Date; end: Date } {
    return resolvePeriod(query.from, query.to);
  }

  /**
   * Расходы за период по статьям, крупные сверху.
   *
   * Дата расхода — колонка DATE, поэтому сравнивается с местными датами
   * напрямую, без сдвига на часовой пояс.
   */
  private async expenseSummary(query: ReportQuery): Promise<ExpenseSummary> {
    const grouped = await this.prisma.expense.groupBy({
      by: ['categoryId'],
      where: {
        spentOn: {
          gte: new Date(`${query.from}T00:00:00.000Z`),
          lte: new Date(`${query.to}T00:00:00.000Z`),
        },
        deletedAt: null,
      },
      _sum: { amount: true },
      _count: true,
    });
    if (grouped.length === 0) return { total: 0, count: 0, byCategory: [] };

    const categories = await this.prisma.expenseCategory.findMany({
      where: { id: { in: grouped.map((row) => row.categoryId) } },
    });
    const byId = new Map(categories.map((category) => [category.id, category]));

    const byCategory = grouped
      .map((row) => ({
        categoryId: row.categoryId,
        code: (byId.get(row.categoryId)?.code ?? null) as ExpenseCategoryCode | null,
        name: byId.get(row.categoryId)?.name ?? '',
        amount: row._sum.amount ?? 0,
        count: row._count,
      }))
      .sort((a, b) => b.amount - a.amount);

    return {
      total: byCategory.reduce((sum, row) => sum + row.amount, 0),
      count: byCategory.reduce((sum, row) => sum + row.count, 0),
      byCategory,
    };
  }

  async summary(query: ReportQuery): Promise<ReportSummary> {
    const { start, end } = this.range(query);
    const period = { gte: start, lt: end };

    const [sales, returns, payments, repaid, open, site, expenses] = await Promise.all([
      // Удалённые чеки не выручка: ни в сумму, ни в число чеков.
      this.prisma.sale.aggregate({
        where: { createdAt: period, canceledAt: null },
        _sum: { total: true, profit: true, itemDiscount: true, orderDiscount: true },
        _count: true,
      }),
      this.prisma.return.aggregate({
        where: { createdAt: period },
        _sum: { total: true, profitReversed: true },
        _count: true,
      }),
      this.channels.breakdown({ sale: { createdAt: period, canceledAt: null } }),
      this.channels.debtRepayments({ createdAt: period }),
      this.prisma.debt.aggregate({
        where: { closedAt: null },
        _sum: { amount: true, paid: true, writtenOff: true },
      }),
      // Заказы с сайта — те же чеки, только со ссылкой на заказ.
      this.prisma.sale.aggregate({
        where: { createdAt: period, canceledAt: null, orderId: { not: null } },
        _sum: { total: true },
        _count: true,
      }),
      this.expenseSummary(query),
    ]);

    const revenue = (sales._sum.total ?? 0) - (returns._sum.total ?? 0);
    const profit = (sales._sum.profit ?? 0) - (returns._sum.profitReversed ?? 0);
    const salesCount = sales._count;

    return {
      revenue,
      profit,
      expenses,
      netProfit: profit - expenses.total,
      salesCount,
      averageCheck: salesCount === 0 ? 0 : Math.round((sales._sum.total ?? 0) / salesCount),
      returnsTotal: returns._sum.total ?? 0,
      returnsCount: returns._count,
      discountTotal: (sales._sum.itemDiscount ?? 0) + (sales._sum.orderDiscount ?? 0),
      payments,
      debtRepaid: { cash: repaid.cash, cashless: repaid.cashless, count: repaid.count },
      debtOutstanding:
        (open._sum.amount ?? 0) - (open._sum.paid ?? 0) - (open._sum.writtenOff ?? 0),
      siteOrders: { count: site._count, total: site._sum.total ?? 0 },
    };
  }

  async daily(query: ReportQuery): Promise<DailyPoint[]> {
    const { start, end } = this.range(query);

    // Группировка по дню выполняется в базе со сдвигом на местное время:
    // вытаскивать все продажи ради подсчёта в приложении незачем.
    const rows = await this.prisma.$queryRaw<
      Array<{ date: string; revenue: bigint; profit: bigint; sales_count: bigint }>
    >`
      SELECT
        to_char("createdAt" + make_interval(mins => ${TZ_OFFSET_MINUTES}::int), 'YYYY-MM-DD') AS date,
        COALESCE(SUM(total), 0)  AS revenue,
        COALESCE(SUM(profit), 0) AS profit,
        COUNT(*)                 AS sales_count
      FROM sales
      WHERE "createdAt" >= ${start} AND "createdAt" < ${end} AND "canceledAt" IS NULL
      GROUP BY 1
      ORDER BY 1
    `;

    const refunds = await this.prisma.$queryRaw<
      Array<{ date: string; total: bigint; profit_reversed: bigint }>
    >`
      SELECT
        to_char("createdAt" + make_interval(mins => ${TZ_OFFSET_MINUTES}::int), 'YYYY-MM-DD') AS date,
        COALESCE(SUM(total), 0)            AS total,
        COALESCE(SUM("profitReversed"), 0) AS profit_reversed
      FROM returns
      WHERE "createdAt" >= ${start} AND "createdAt" < ${end}
      GROUP BY 1
    `;

    // Возврат вычитается в свой день. День, когда были только возвраты, тоже
    // попадает в ряд — с отрицательной выручкой, иначе сумма по дням не сошлась
    // бы с итогом периода.
    const byDate = new Map<string, DailyPoint>();
    for (const row of rows) {
      byDate.set(row.date, {
        date: row.date,
        revenue: Number(row.revenue),
        profit: Number(row.profit),
        salesCount: Number(row.sales_count),
      });
    }
    for (const row of refunds) {
      const point = byDate.get(row.date) ?? { date: row.date, revenue: 0, profit: 0, salesCount: 0 };
      point.revenue -= Number(row.total);
      point.profit -= Number(row.profit_reversed);
      byDate.set(row.date, point);
    }

    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }

  async topProducts(query: ReportQuery, limit = 10): Promise<TopProduct[]> {
    const { start, end } = this.range(query);

    const rows = await this.prisma.$queryRaw<
      Array<{
        product_id: string;
        name_ru: string;
        quantity: bigint;
        revenue: bigint;
        profit: bigint;
      }>
    >`
      SELECT
        si."productId" AS product_id,
        MIN(si."nameRu") AS name_ru,
        SUM(si.quantity - si."returnedQuantity") AS quantity,
        SUM(si.total - ROUND(si.total * si."returnedQuantity"::numeric / si.quantity)) AS revenue,
        SUM(
          (si.total - ROUND(si.total * si."returnedQuantity"::numeric / si.quantity))
          - si."unitCost" * (si.quantity - si."returnedQuantity")
        ) AS profit
      FROM sale_items si
      JOIN sales s ON s.id = si."saleId"
      WHERE s."createdAt" >= ${start} AND s."createdAt" < ${end} AND s."canceledAt" IS NULL
      GROUP BY si."productId"
      HAVING SUM(si.quantity - si."returnedQuantity") > 0
      ORDER BY revenue DESC
      LIMIT ${limit}
    `;

    return rows.map((row) => ({
      productId: row.product_id,
      nameRu: row.name_ru,
      quantity: Number(row.quantity),
      revenue: Number(row.revenue),
      profit: Number(row.profit),
    }));
  }

  async cashierStats(query: ReportQuery): Promise<CashierStat[]> {
    const { start, end } = this.range(query);

    const [grouped, refunds] = await Promise.all([
      this.prisma.sale.groupBy({
        by: ['cashierId'],
        where: { createdAt: { gte: start, lt: end }, canceledAt: null },
        _sum: { total: true, itemDiscount: true, orderDiscount: true },
        _count: true,
      }),
      this.prisma.return.groupBy({
        by: ['cashierId'],
        where: { createdAt: { gte: start, lt: end } },
        _sum: { total: true },
        _count: true,
      }),
    ]);

    if (grouped.length === 0) return [];
    const refundByCashier = new Map(
      refunds.map((row) => [row.cashierId, { total: row._sum.total ?? 0, count: row._count }]),
    );

    const users = await this.prisma.user.findMany({
      where: { id: { in: grouped.map((row) => row.cashierId) } },
      select: { id: true, fullName: true },
    });
    const nameById = new Map(users.map((user) => [user.id, user.fullName]));

    return grouped
      .map((row) => ({
        cashierId: row.cashierId,
        cashierName: nameById.get(row.cashierId) ?? 'Неизвестно',
        salesCount: row._count,
        revenue: row._sum.total ?? 0,
        discountTotal: (row._sum.itemDiscount ?? 0) + (row._sum.orderDiscount ?? 0),
        returnsTotal: refundByCashier.get(row.cashierId)?.total ?? 0,
        returnsCount: refundByCashier.get(row.cashierId)?.count ?? 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);
  }
}
