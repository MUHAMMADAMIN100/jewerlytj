import { useQuery } from '@tanstack/react-query';
import type { Diram, ExpenseSummary, PaymentBreakdown } from '@chrono/shared';
import { api } from '@/shared/api/client';
import { localDate } from '@/shared/lib/local-date';

// Границы периода считаются в местных сутках по Душанбе.
export { localDate };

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
  /** Сколько покупатели должны сейчас. */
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
  returnsTotal: Diram;
  returnsCount: number;
}

export interface Period {
  from: string;
  to: string;
}

const reportKeys = {
  summary: (period: Period) => ['reports', 'summary', period.from, period.to] as const,
  daily: (period: Period) => ['reports', 'daily', period.from, period.to] as const,
  top: (period: Period) => ['reports', 'top', period.from, period.to] as const,
  cashiers: (period: Period) => ['reports', 'cashiers', period.from, period.to] as const,
};

function query(period: Period): string {
  return `?from=${period.from}&to=${period.to}`;
}

export function useReportSummary(period: Period) {
  return useQuery({
    queryKey: reportKeys.summary(period),
    queryFn: ({ signal }) => api.get<ReportSummary>(`/reports/summary${query(period)}`, signal),
  });
}

export function useReportDaily(period: Period) {
  return useQuery({
    queryKey: reportKeys.daily(period),
    queryFn: ({ signal }) => api.get<DailyPoint[]>(`/reports/daily${query(period)}`, signal),
  });
}

export function useTopProducts(period: Period) {
  return useQuery({
    queryKey: reportKeys.top(period),
    queryFn: ({ signal }) => api.get<TopProduct[]>(`/reports/top-products${query(period)}`, signal),
  });
}

export function useCashierStats(period: Period) {
  return useQuery({
    queryKey: reportKeys.cashiers(period),
    queryFn: ({ signal }) => api.get<CashierStat[]>(`/reports/cashiers${query(period)}`, signal),
  });
}

const DAY_MS = 86_400_000;

/**
 * Такой же по длине период прямо перед данным: для «+12 % к прошлой неделе».
 * Даты — местные сутки, без часового пояса устройства.
 */
export function previousPeriod(period: Period): Period {
  const from = Date.parse(`${period.from}T00:00:00Z`);
  const to = Date.parse(`${period.to}T00:00:00Z`);
  const length = to - from + DAY_MS;
  const day = (value: number) => new Date(value).toISOString().slice(0, 10);
  return { from: day(from - length), to: day(to - length) };
}

export const PERIODS = {
  today: (): Period => ({ from: localDate(), to: localDate() }),
  week: (): Period => ({ from: localDate(-6), to: localDate() }),
  month: (): Period => ({ from: localDate(-29), to: localDate() }),
};
