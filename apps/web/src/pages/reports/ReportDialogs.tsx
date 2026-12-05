import { Suspense, type ReactNode } from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { formatMoney, type Diram } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { lazyWithReload } from '@/shared/lib/lazy-with-reload';
import { countLabel } from '@/shared/lib/plural';
import { Badge, Button, Dialog, EmptyState, Money, Skeleton } from '@/shared/ui';
import { categoryLabel } from '@/entities/expense/api';
import { useProduct } from '@/entities/product/api';
import type { CashierStat, DailyPoint, ReportSummary, TopProduct } from '@/entities/report/api';
import { useSalesOfDay } from '@/entities/sale/api';
import { BankLogo } from '@/features/payment/bank-logo';
import { ReceiptThumb } from '@/features/receipt/ReceiptThumb';
import type { PaymentSlice } from './ReportCharts';

const DailyChart = lazyWithReload(() =>
  import('./ReportCharts').then((module) => ({ default: module.DailyChart })),
);

export type MetricKey = 'revenue' | 'profit' | 'averageCheck' | 'salesCount';

/** Строка разбора: подпись и сумма (или число), итоговая — жирнее. */
function Line({
  label,
  money,
  value,
  sign,
  total,
}: {
  label: string;
  money?: Diram;
  value?: string;
  sign?: '+' | '−';
  total?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-3 py-2',
        total && 'border-t border-border-base pt-3',
      )}
    >
      <span className={cn('text-sm', total ? 'font-semibold text-text' : 'text-text-muted')}>
        {label}
      </span>
      <span className={cn('nums', total ? 'text-lg font-bold text-text' : 'text-text')}>
        {sign && <span className="mr-1">{sign}</span>}
        {money !== undefined ? <Money value={money} size={total ? 'lg' : 'md'} /> : value}
      </span>
    </div>
  );
}

/** «+12 % к прошлому периоду»: зелёным рост, красным падение. */
function Comparison({ current, previous }: { current: number; previous: number | undefined }) {
  const { t } = useTranslation();
  if (previous === undefined) return <Skeleton className="h-14 w-full rounded-2xl" />;
  if (previous === 0) {
    return (
      <p className="rounded-2xl border border-border-base bg-bg/70 px-4 py-3 text-sm text-text-muted">
        {t('reportNoCompare')}
      </p>
    );
  }

  const change = Math.round(((current - previous) / Math.abs(previous)) * 100);
  const up = change >= 0;
  const Icon = up ? TrendingUp : TrendingDown;

  return (
    <div
      className={cn(
        'flex items-center gap-3 rounded-2xl px-4 py-3',
        up ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger',
      )}
    >
      <Icon className="size-5 shrink-0" aria-hidden />
      <span className="text-lg font-bold nums">
        {up ? '+' : '−'}
        {Math.abs(change)} %
      </span>
      <span className="text-sm text-text-muted">{t('reportCompare')}</span>
    </div>
  );
}

/** Окно ключевой цифры: из чего она сложилась, сравнение и мини-график. */
export function MetricDialog({
  metric,
  summary,
  previous,
  daily,
  onClose,
  onPickDay,
}: {
  metric: MetricKey | null;
  summary: ReportSummary;
  previous: ReportSummary | undefined;
  daily: DailyPoint[];
  onClose: () => void;
  onPickDay: (date: string) => void;
}) {
  const { t } = useTranslation();
  if (!metric) return null;

  const gross = summary.revenue + summary.returnsTotal;
  const cost = summary.revenue - summary.profit;

  const titles: Record<MetricKey, string> = {
    revenue: t('revenue'),
    profit: t('profit'),
    averageCheck: t('averageCheck'),
    salesCount: t('salesCount'),
  };
  const currentValue: Record<MetricKey, number> = {
    revenue: summary.revenue,
    profit: summary.profit,
    averageCheck: summary.averageCheck,
    salesCount: summary.salesCount,
  };
  const previousValue = previous
    ? {
        revenue: previous.revenue,
        profit: previous.profit,
        averageCheck: previous.averageCheck,
        salesCount: previous.salesCount,
      }[metric]
    : undefined;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={titles[metric]}
      size="md"
      centered
    >
      <div className="flex flex-col gap-4" data-testid="metric-details">
        <div className="hairline-gold flex items-baseline justify-between rounded-2xl bg-satin px-4 py-3">
          <span className="text-sm font-medium text-text-muted">{titles[metric]}</span>
          {metric === 'salesCount' ? (
            <span className="money-display text-[2rem] leading-none font-bold text-brand-text">
              {summary.salesCount}
            </span>
          ) : (
            <Money value={currentValue[metric]} size="xl" currency />
          )}
        </div>

        <div className="rounded-2xl border border-border-base bg-bg/70 px-4 py-1">
          {metric === 'revenue' && (
            <>
              <Line label={t('reportGross')} money={gross} />
              <Line label={t('returnsTotal')} money={summary.returnsTotal} sign="−" />
              <Line label={t('revenue')} money={summary.revenue} total />
              <Line label={t('discount')} money={summary.discountTotal} />
            </>
          )}
          {metric === 'profit' && (
            <>
              <Line label={t('revenue')} money={summary.revenue} />
              <Line label={t('reportCost')} money={cost} sign="−" />
              <Line label={t('profit')} money={summary.profit} total />
              <Line
                label={t('reportMargin')}
                value={
                  summary.revenue > 0
                    ? `${Math.round((summary.profit / summary.revenue) * 100)} %`
                    : '—'
                }
              />
            </>
          )}
          {metric === 'averageCheck' && (
            <>
              <Line label={t('reportChecksSum')} money={gross} />
              <Line label={t('reportChecks')} value={String(summary.salesCount)} />
              <Line label={t('averageCheck')} money={summary.averageCheck} total />
            </>
          )}
          {metric === 'salesCount' && (
            <>
              <Line label={t('reportChecks')} value={String(summary.salesCount)} />
              <Line label={t('reportReturnsCount')} value={String(summary.returnsCount)} />
              <Line label={t('averageCheck')} money={summary.averageCheck} total />
            </>
          )}
        </div>

        <Comparison current={currentValue[metric]} previous={previousValue} />

        {daily.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-semibold text-text-muted">{t('reportByDay')}</p>
            <Suspense fallback={<Skeleton className="h-36 w-full" />}>
              <DailyChart data={daily} compact onPick={onPickDay} />
            </Suspense>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/**
 * Окно расходов: как из прибыли с продаж получилась чистая прибыль и на что
 * ушли деньги — по статьям, от крупной к мелкой, с долей от всех расходов.
 */
export function ExpensesDialog({
  open,
  summary,
  onClose,
  onOpenList,
}: {
  open: boolean;
  summary: ReportSummary;
  onClose: () => void;
  onOpenList: () => void;
}) {
  const { t, language } = useTranslation();
  if (!open) return null;

  const { expenses } = summary;
  const share = (amount: number) =>
    expenses.total > 0 ? Math.round((amount / expenses.total) * 100) : 0;

  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={t('expenses')}
      size="md"
      centered
      footer={
        <Button variant="secondary" size="lg" block onClick={onOpenList}>
          {t('expensesOpenList')}
        </Button>
      }
    >
      <div className="flex flex-col gap-4" data-testid="expense-details">
        <div className="rounded-2xl border border-border-base bg-bg/70 px-4 py-1">
          <Line label={t('profitFromSales')} money={summary.profit} />
          <Line label={t('expenses')} money={expenses.total} sign="−" />
          <Line label={t('netProfit')} money={summary.netProfit} total />
        </div>

        {expenses.byCategory.length === 0 ? (
          <p className="rounded-2xl border border-border-base bg-bg/70 px-4 py-3 text-sm text-text-muted">
            {t('expenseNone')}
          </p>
        ) : (
          <div>
            <p className="mb-2 text-sm font-semibold text-text-muted">{t('expensesByCategory')}</p>
            <ul className="flex flex-col gap-3">
              {expenses.byCategory.map((row) => (
                <li key={row.categoryId} className="rounded-2xl border border-border-base bg-bg/70 px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate font-semibold text-text">
                      {categoryLabel(row, t)}
                    </span>
                    <Money value={row.amount} size="lg" />
                  </div>
                  {/* Доля статьи — полоской: какая съедает больше, видно сразу. */}
                  <span aria-hidden className="mt-2 block h-1.5 rounded-full bg-surface">
                    <span
                      className="block h-full rounded-full bg-brand"
                      style={{ width: `${Math.max(2, share(row.amount))}%` }}
                    />
                  </span>
                  <div className="mt-1 flex justify-between gap-3 text-xs text-text-faint">
                    <span>
                      {t('reportShare')}: {share(row.amount)} %
                    </span>
                    <span>
                      {countLabel(row.count, language, {
                        ru: ['расход', 'расхода', 'расходов'],
                        tj: t('expenseCount'),
                      })}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Окно способов оплаты: сумма, доля и число чеков по каждому. */
export function PaymentsDialog({
  slices,
  counts,
  debtRepaid,
  focus,
  onClose,
}: {
  slices: PaymentSlice[];
  counts: Record<string, number>;
  debtRepaid: ReportSummary['debtRepaid'];
  focus: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  if (focus === null) return null;

  const total = slices.reduce((sum, slice) => sum + slice.amount, 0);
  const repaidTotal = debtRepaid.cash + debtRepaid.cashless;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('byPayment')}
      size="md"
      centered
    >
      <ul className="flex flex-col gap-3" data-testid="payments-details">
        {slices.map((slice) => (
          <li
            key={slice.key}
            className={cn(
              'rounded-2xl border border-border-base bg-bg/70 px-4 py-3',
              slice.key === focus && 'hairline-gold bg-brand-soft',
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 font-semibold text-text">
                <span
                  aria-hidden
                  className="size-3 shrink-0 rounded-full"
                  style={{ background: `var(--chart-${slice.slot})` }}
                />
                <BankLogo name={slice.name} className="size-6" />
                <span className="truncate">{slice.name}</span>
              </span>
              <Money value={slice.amount} size="lg" />
            </div>
            <div className="mt-1 flex justify-between gap-3 text-xs text-text-faint">
              <span>
                {t('reportShare')}:{' '}
                {total > 0 ? `${Math.round((slice.amount / total) * 100)} %` : '—'}
              </span>
              <span>
                {t('reportChecks')}: {counts[slice.key] ?? 0}
              </span>
            </div>
          </li>
        ))}

        {/* Погашения прошлых долгов: доля выручки у них не считается — это
            деньги за продажи, которые уже вошли в выручку раньше. */}
        {repaidTotal > 0 && (
          <li
            className={cn(
              'rounded-2xl bg-success-soft px-4 py-3',
              focus === 'debt-repaid' && 'hairline-gold',
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="font-semibold text-text">{t('debtRepaidReport')}</span>
              <Money value={repaidTotal} size="lg" tone="success" />
            </div>
            <div className="mt-1 flex justify-between gap-3 text-xs text-text-muted">
              <span>
                {t('cash')}: {formatMoney(debtRepaid.cash)} · {t('cashless')}:{' '}
                {formatMoney(debtRepaid.cashless)}
              </span>
              <span>
                {t('reportChecks')}: {debtRepaid.count}
              </span>
            </div>
          </li>
        )}
      </ul>
    </Dialog>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-border-base bg-bg/70 px-4 py-3">
      <p className="text-xs font-medium text-text-faint">{label}</p>
      <div className="mt-0.5 text-[15px] font-semibold text-text">{children}</div>
    </div>
  );
}

/** Окно товара из топа: продажи за период и остаток прямо сейчас. */
export function TopProductDialog({
  row,
  onClose,
}: {
  row: TopProduct | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { data: product } = useProduct(row?.productId ?? null);
  if (!row) return null;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={row.nameRu} size="md" centered>
      <div className="grid grid-cols-2 gap-3" data-testid="top-product-details">
        <Fact label={t('revenue')}>
          <Money value={row.revenue} size="md" />
        </Fact>
        <Fact label={t('profit')}>
          <Money value={row.profit} size="md" tone="success" />
        </Fact>
        <Fact label={t('reportSold')}>
          <span className="nums">
            {row.quantity} {t('pieces')}
          </span>
        </Fact>
        <Fact label={t('reportAveragePrice')}>
          <Money value={row.quantity > 0 ? Math.round(row.revenue / row.quantity) : 0} size="md" />
        </Fact>
        <Fact label={t('reportMargin')}>
          <span className="nums">
            {row.revenue > 0 ? `${Math.round((row.profit / row.revenue) * 100)} %` : '—'}
          </span>
        </Fact>
        <Fact label={t('reportStockNow')}>
          {product ? (
            <span className="nums">
              {product.stock} {t('pieces')}
            </span>
          ) : (
            <Skeleton className="h-5 w-16" />
          )}
        </Fact>
      </div>
    </Dialog>
  );
}

/** Окно кассира: продажи, выручка, средний чек, скидки и возвраты. */
export function CashierDialog({ row, onClose }: { row: CashierStat | null; onClose: () => void }) {
  const { t } = useTranslation();
  if (!row) return null;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={row.cashierName}
      size="md"
      centered
    >
      <div className="grid grid-cols-2 gap-3" data-testid="cashier-details">
        <Fact label={t('salesCount')}>
          <span className="nums">{row.salesCount}</span>
        </Fact>
        <Fact label={t('revenue')}>
          <Money value={row.revenue} size="md" />
        </Fact>
        <Fact label={t('averageCheck')}>
          <Money
            value={row.salesCount > 0 ? Math.round(row.revenue / row.salesCount) : 0}
            size="md"
          />
        </Fact>
        <Fact label={t('discount')}>
          <Money
            value={row.discountTotal}
            size="md"
            tone={row.discountTotal > 0 ? 'danger' : 'default'}
          />
        </Fact>
        <Fact label={t('returnsTotal')}>
          <Money
            value={row.returnsTotal}
            size="md"
            tone={row.returnsTotal > 0 ? 'danger' : 'default'}
          />
        </Fact>
        <Fact label={t('reportReturnsCount')}>
          <span className="nums">{row.returnsCount}</span>
        </Fact>
      </div>
    </Dialog>
  );
}

/** Окно дня: все чеки за выбранные местные сутки. */
export function DayDialog({ date, onClose }: { date: string | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { data: sales, isLoading } = useSalesOfDay(date);
  if (!date) return null;

  const title = `${t('reportDaySales')} · ${new Date(`${date}T00:00:00`).toLocaleDateString('ru-RU')}`;
  // Удалённые чеки видны в списке серыми, но в сумму и счёт не входят.
  const counted = (sales ?? []).filter((sale) => !sale.canceledAt);
  const total = counted.reduce((sum, sale) => sum + sale.total - sale.returnedTotal, 0);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={title} size="md" centered>
      <div className="flex flex-col gap-3" data-testid="day-details">
        {isLoading ? (
          <Skeleton className="h-40 w-full rounded-2xl" />
        ) : !sales || sales.length === 0 ? (
          <EmptyState title={t('reportDayEmpty')} />
        ) : (
          <>
            <div className="hairline-gold flex items-baseline justify-between rounded-2xl bg-satin px-4 py-3">
              <span className="text-sm font-medium text-text-muted">
                {t('reportChecks')}: {counted.length}
              </span>
              <Money value={total} size="lg" tone="brand" currency />
            </div>
            <ul className="divide-y divide-border-base rounded-2xl border border-border-base">
              {sales.map((sale) => (
                <li
                  key={sale.id}
                  className={cn(
                    'flex items-center gap-3 px-4 py-2.5',
                    sale.canceledAt && 'opacity-60',
                  )}
                >
                  <ReceiptThumb
                    photoId={sale.coverPhotoId}
                    extra={sale.items.length - 1}
                    muted={Boolean(sale.canceledAt)}
                    className="sm:size-10"
                    iconClassName={
                      sale.canceledAt
                        ? 'bg-bg-subtle text-text-faint'
                        : 'bg-brand-soft text-brand-text'
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-semibold text-text">
                      {t('receiptNumber')} {sale.number}
                      {sale.canceledAt && <Badge tone="neutral">{t('receiptCanceled')}</Badge>}
                    </p>
                    <p className="truncate text-xs text-text-faint">
                      {new Date(sale.createdAt).toLocaleTimeString('ru-RU', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {' · '}
                      {sale.cashierName}
                    </p>
                  </div>
                  <Money
                    value={sale.total}
                    size="md"
                    className={cn(sale.canceledAt && 'line-through')}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Dialog>
  );
}
