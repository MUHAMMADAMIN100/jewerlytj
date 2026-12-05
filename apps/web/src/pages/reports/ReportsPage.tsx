import { Suspense, useState, type ReactNode } from 'react';
import {
  BarChart3,
  ChevronRight,
  Coins,
  Globe,
  HandCoins,
  PiggyBank,
  Receipt,
  ShoppingBag,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { formatMoney } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { lazyWithReload } from '@/shared/lib/lazy-with-reload';
import { countLabel } from '@/shared/lib/plural';
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  EmptyState,
  Money,
  SegmentedControl,
  Skeleton,
} from '@/shared/ui';
import {
  PERIODS,
  previousPeriod,
  useCashierStats,
  useReportDaily,
  useReportSummary,
  useTopProducts,
  type CashierStat,
  type Period,
  type ReportSummary,
  type TopProduct,
} from '@/entities/report/api';
import { BankLogo } from '@/features/payment/bank-logo';
import type { PaymentSlice } from './ReportCharts';
import {
  CashierDialog,
  DayDialog,
  ExpensesDialog,
  MetricDialog,
  PaymentsDialog,
  TopProductDialog,
  type MetricKey,
} from './ReportDialogs';

// Графики весят заметно больше остальной страницы, поэтому подгружаются
// отдельно и только здесь: касса не должна платить за них скоростью запуска.
const DailyChart = lazyWithReload(() =>
  import('./ReportCharts').then((module) => ({ default: module.DailyChart })),
);
const PaymentsDonut = lazyWithReload(() =>
  import('./ReportCharts').then((module) => ({ default: module.PaymentsDonut })),
);

type PeriodKey = 'today' | 'week' | 'month';

/**
 * Слот палитры диаграмм: 1 — наличные, 2–5 — банки по порядку, 6 — долг.
 * У долга свой цвет всегда: его нельзя спутать с банком, куда пришли деньги.
 */
function slotFor(index: number): number {
  return Math.min(index + 2, 5);
}

const DEBT_SLOT = 6;

export default function ReportsPage() {
  const { t, language } = useTranslation();
  const [periodKey, setPeriodKey] = useState<PeriodKey>('today');
  const period: Period = PERIODS[periodKey]();

  const { data: summary, isLoading } = useReportSummary(period);
  const { data: previous } = useReportSummary(previousPeriod(period));
  const { data: daily } = useReportDaily(period);
  const { data: top } = useTopProducts(period);
  const { data: cashiers } = useCashierStats(period);

  const [metric, setMetric] = useState<MetricKey | null>(null);
  const [paymentFocus, setPaymentFocus] = useState<string | null>(null);
  const [topRow, setTopRow] = useState<TopProduct | null>(null);
  const [cashierRow, setCashierRow] = useState<CashierStat | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [expensesOpen, setExpensesOpen] = useState(false);
  const navigate = useNavigate();

  const slices: PaymentSlice[] = summary
    ? [
        { key: 'cash', name: t('cash'), amount: summary.payments.cash, slot: 1 },
        ...summary.payments.byChannel.map((row, index) => ({
          key: row.channelId,
          name: row.name,
          amount: row.amount,
          slot: slotFor(index),
        })),
        // В долг — часть выручки, за которую денег ещё нет. Появляется,
        // только если за период что-то отдали в долг.
        ...(summary.payments.debt > 0
          ? [{ key: 'debt', name: t('toDebt'), amount: summary.payments.debt, slot: DEBT_SLOT }]
          : []),
      ]
    : [];
  const topMax = Math.max(1, ...(top ?? []).map((row) => row.revenue));
  const counts: Record<string, number> = summary
    ? {
        cash: summary.payments.cashCount,
        ...Object.fromEntries(summary.payments.byChannel.map((row) => [row.channelId, row.count])),
        debt: summary.payments.debtCount,
      }
    : {};

  // «Открыть расходы» ведёт в раздел с тем же периодом, что у отчёта.
  const expensesDialog = (current: ReportSummary) => (
    <ExpensesDialog
      open={expensesOpen}
      summary={current}
      onClose={() => setExpensesOpen(false)}
      onOpenList={() => navigate(`/expenses?period=${periodKey}`)}
    />
  );

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-inset z-10 glass border-b border-border-base/60 px-4 py-3">
        <h1 className="mb-3 font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.01em] text-text">
          {t('reports')}
        </h1>

        <SegmentedControl
          value={periodKey}
          onChange={setPeriodKey}
          options={[
            { value: 'today', label: t('today') },
            { value: 'week', label: t('week') },
            { value: 'month', label: t('month') },
          ]}
        />
      </header>

      <div className="flex-1 space-y-4 p-4 pb-24">
        {isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-24 w-full" />
            ))}
          </div>
        ) : !summary || (summary.salesCount === 0 && summary.expenses.count === 0) ? (
          <EmptyState icon={<BarChart3 />} title={t('nothingFound')} />
        ) : summary.salesCount === 0 ? (
          // Продаж не было, а расходы были — аренду платят и в выходной:
          // отчёт показывает их и чистую прибыль в минусе.
          <>
            <p className="rounded-2xl bg-bg-subtle px-4 py-3 text-sm text-text-muted">
              {t('expensesNoSales')}
            </p>
            <ExpenseCards summary={summary} onOpen={() => setExpensesOpen(true)} />
            {expensesDialog(summary)}
          </>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label={t('revenue')}
                value={summary.revenue}
                icon={<TrendingUp />}
                accent
                onClick={() => setMetric('revenue')}
              />
              <MetricCard
                label={t('profit')}
                value={summary.profit}
                icon={<Coins />}
                tone="success"
                onClick={() => setMetric('profit')}
              />
              <MetricCard
                label={t('averageCheck')}
                value={summary.averageCheck}
                icon={<Receipt />}
                onClick={() => setMetric('averageCheck')}
              />
              <MetricCard
                label={t('salesCount')}
                icon={<ShoppingBag />}
                plain={String(summary.salesCount)}
                hint={
                  summary.returnsCount > 0
                    ? `${t('returnsTotal')}: ${summary.returnsCount}`
                    : undefined
                }
                onClick={() => setMetric('salesCount')}
              />
            </div>

            <ExpenseCards summary={summary} onOpen={() => setExpensesOpen(true)} />

            {/* Заказы с сайта отдельной строкой: сколько их продано и на какую
                сумму. В выручке выше они уже есть. */}
            <button
              type="button"
              onClick={() => navigate('/orders?status=SOLD')}
              className="w-full cursor-pointer text-left"
              data-testid="report-site-orders"
            >
              <Card className="flex items-center gap-3 px-4 py-3 transition-shadow hover:shadow-raised">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand-text">
                  <Globe className="size-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-text">
                    {t('siteOrdersReport')}
                  </span>
                  <span className="block truncate text-xs text-text-muted">
                    {t('siteOrdersReportHint')}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <Money value={summary.siteOrders.total} size="lg" />
                  <span className="block text-xs text-text-muted">
                    {countLabel(summary.siteOrders.count, language, {
                      ru: ['заказ', 'заказа', 'заказов'],
                      tj: t('orderCount'),
                    })}
                  </span>
                </span>
                <ChevronRight className="size-5 shrink-0 text-text-faint" aria-hidden />
              </Card>
            </button>

            <p className="text-sm text-text-faint">{t('reportTapHint')}</p>

            {/* На широком экране карточки идут парами: справа от графика —
                способы оплаты, справа от топа — кассиры. Уже 1280 px — одна
                колонка, иначе у кольца и сумм не остаётся места. */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {daily && daily.length > 0 && (
                // График тянется на высоту соседней карточки, а не оставляет
                // под собой пустоту.
                <Card className="flex flex-col">
                  <CardHeader>
                    <CardTitle>{t('revenue')}</CardTitle>
                    {/* Легенда: две серии, одна ось — цвет не единственный признак. */}
                    <div className="flex items-center gap-4 text-xs text-text-muted">
                      <span className="flex items-center gap-1.5">
                        <span aria-hidden className="size-2.5 rounded-sm bg-brand" />
                        {t('revenue')}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span aria-hidden className="h-0.5 w-3.5 rounded-full bg-success" />
                        {t('profit')}
                      </span>
                    </div>
                  </CardHeader>
                  <CardBody className="flex-1">
                    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                      <DailyChart data={daily} onPick={setDay} fill />
                    </Suspense>
                  </CardBody>
                </Card>
              )}

              <Card>
                <CardHeader>
                  <CardTitle>{t('byPayment')}</CardTitle>
                </CardHeader>
                <div className="flex flex-col items-center gap-4 p-4 sm:flex-row sm:items-start">
                  {slices.some((slice) => slice.amount > 0) && (
                    <Suspense fallback={<Skeleton className="size-48 rounded-full" />}>
                      <PaymentsDonut slices={slices} onPick={setPaymentFocus} />
                    </Suspense>
                  )}

                  <ul className="flex w-full min-w-0 flex-col gap-1">
                    {slices.map((slice) => (
                      <li key={slice.key}>
                        <RowButton onClick={() => setPaymentFocus(slice.key)}>
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              aria-hidden
                              className="size-3 shrink-0 rounded-full"
                              style={{ background: `var(--chart-${slice.slot})` }}
                            />
                            <BankLogo name={slice.name} className="size-5" />
                            <span
                              className={cn(
                                'truncate text-[15px]',
                                slice.key === 'cash' ? 'font-medium text-text' : 'text-text-muted',
                              )}
                            >
                              {slice.name}
                            </span>
                          </span>
                          <Money
                            value={slice.amount}
                            size="md"
                            tone={slice.amount > 0 ? 'default' : 'muted'}
                          />
                        </RowButton>
                      </li>
                    ))}

                    {summary.discountTotal > 0 && (
                      <li>
                        <RowButton onClick={() => setMetric('revenue')}>
                          <span className="text-[15px] text-text-muted">{t('discount')}</span>
                          <Money value={-summary.discountTotal} size="md" tone="danger" />
                        </RowButton>
                      </li>
                    )}
                    {summary.returnsTotal > 0 && (
                      <li>
                        <RowButton onClick={() => setMetric('revenue')}>
                          <span className="text-[15px] text-text-muted">{t('returnsTotal')}</span>
                          <Money value={-summary.returnsTotal} size="md" tone="danger" />
                        </RowButton>
                      </li>
                    )}
                    {/* Деньги за прошлые долги — не выручка периода, но в кассу и
                      на банки они пришли именно сейчас. */}
                    {summary.debtRepaid.count > 0 && (
                      <li>
                        <RowButton onClick={() => setPaymentFocus('debt-repaid')}>
                          <span className="text-[15px] text-text-muted">
                            {t('debtRepaidReport')}
                          </span>
                          <Money
                            value={summary.debtRepaid.cash + summary.debtRepaid.cashless}
                            size="md"
                            tone="success"
                          />
                        </RowButton>
                      </li>
                    )}
                    {summary.debtOutstanding > 0 && (
                      <li>
                        <RowButton onClick={() => navigate('/debts')}>
                          <span className="flex items-center gap-2 text-[15px] text-text-muted">
                            <HandCoins className="size-4" aria-hidden />
                            {t('debtOutstanding')}
                          </span>
                          <Money value={summary.debtOutstanding} size="md" tone="danger" />
                        </RowButton>
                      </li>
                    )}
                  </ul>
                </div>
              </Card>

              <Card data-testid="top-products">
                <CardHeader>
                  <CardTitle>{t('topProducts')}</CardTitle>
                </CardHeader>
                <ul className="flex flex-col gap-1 p-2">
                  {(top ?? []).map((row, index) => (
                    <li key={row.productId}>
                      <RowButton onClick={() => setTopRow(row)}>
                        {/* Строка во всю ширину: дорожка полоски одинаковой длины
                            у всех товаров, иначе полоски не сравнить. */}
                        <span className="flex min-w-0 flex-1 items-center gap-3">
                          <span className="w-6 shrink-0 text-center text-sm font-bold nums text-text-faint">
                            {index + 1}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-medium text-text">
                              {row.nameRu}
                            </span>
                            <span className="block text-xs text-text-faint">
                              {row.quantity} {t('pieces')} · {t('profit')}:{' '}
                              {formatMoney(row.profit)}
                            </span>
                            {/* Доля от лидера — полоской прямо в строке: сравнение
                              видно без отдельной диаграммы. */}
                            <span
                              aria-hidden
                              className="mt-1.5 block h-1.5 rounded-full bg-bg-subtle"
                            >
                              <span
                                className="block h-full rounded-full bg-brand"
                                style={{
                                  width: `${Math.max(2, Math.round((row.revenue / topMax) * 100))}%`,
                                }}
                              />
                            </span>
                          </span>
                        </span>
                        <Money value={row.revenue} size="lg" className="min-w-28 shrink-0 text-right" />
                      </RowButton>
                    </li>
                  ))}
                </ul>
              </Card>

              <Card data-testid="cashier-stats">
                <CardHeader>
                  <CardTitle>{t('byCashier')}</CardTitle>
                </CardHeader>
                {/* Кассиров бывает много — список прокручивается внутри
                  карточки, не растягивая страницу. */}
                <ul className="flex max-h-[34rem] flex-col gap-1 overflow-y-auto p-2">
                  {(cashiers ?? []).map((row) => (
                    <li key={row.cashierId}>
                      <RowButton onClick={() => setCashierRow(row)}>
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-medium text-text">
                            {row.cashierName}
                          </span>
                          <span className="block text-xs text-text-faint">
                            {t('salesCount')}: {row.salesCount}
                            {row.discountTotal > 0 && (
                              <>
                                {' · '}
                                {t('discount')}: {formatMoney(row.discountTotal)}
                              </>
                            )}
                          </span>
                        </span>
                        <Money value={row.revenue} size="lg" />
                      </RowButton>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>

            {expensesDialog(summary)}
            <MetricDialog
              metric={metric}
              summary={summary}
              previous={previous}
              daily={daily ?? []}
              onClose={() => setMetric(null)}
              onPickDay={(date) => {
                setMetric(null);
                setDay(date);
              }}
            />
            <PaymentsDialog
              slices={slices}
              counts={counts}
              debtRepaid={summary.debtRepaid}
              focus={paymentFocus}
              onClose={() => setPaymentFocus(null)}
            />
            <TopProductDialog row={topRow} onClose={() => setTopRow(null)} />
            <CashierDialog row={cashierRow} onClose={() => setCashierRow(null)} />
            <DayDialog date={day} onClose={() => setDay(null)} />
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Строка-кнопка отчёта: вся строка — зона нажатия не ниже 44 px, стрелка
 * справа подсказывает, что за ней есть подробности.
 */
function RowButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-bg-subtle"
    >
      <span className="flex min-w-0 flex-1 items-center justify-between gap-3">{children}</span>
      <ChevronRight className="size-4 shrink-0 text-text-faint" aria-hidden />
    </button>
  );
}

/**
 * Расходы магазина и то, что осталось от прибыли после них. Обе плитки
 * открывают одно окно: как из прибыли получилась чистая и разбор по статьям.
 */
function ExpenseCards({ summary, onOpen }: { summary: ReportSummary; onOpen: () => void }) {
  const { t, language } = useTranslation();

  return (
    <div className="grid gap-3 sm:grid-cols-2" data-testid="report-expenses">
      <MetricCard
        label={t('expenses')}
        value={summary.expenses.total}
        icon={<Wallet />}
        tone={summary.expenses.total > 0 ? 'danger' : undefined}
        hint={
          summary.expenses.count > 0
            ? countLabel(summary.expenses.count, language, {
                ru: ['расход', 'расхода', 'расходов'],
                tj: t('expenseCount'),
              })
            : undefined
        }
        onClick={onOpen}
      />
      <MetricCard
        label={t('netProfit')}
        value={summary.netProfit}
        icon={<PiggyBank />}
        tone={summary.netProfit < 0 ? 'danger' : 'success'}
        onClick={onOpen}
      />
    </div>
  );
}

function MetricCard({
  label,
  value,
  plain,
  hint,
  tone,
  accent,
  icon,
  onClick,
}: {
  label: string;
  value?: number;
  plain?: string;
  hint?: string;
  tone?: 'success' | 'danger';
  /** Главная плитка — выручка — на фирменном градиенте. */
  accent?: boolean;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <Card
      className={cn(
        'relative overflow-hidden transition-shadow hover:shadow-raised',
        accent && 'border-transparent bg-brand-gradient shadow-glow-brand',
      )}
    >
      {accent && (
        <span
          aria-hidden
          className="pointer-events-none absolute -right-10 -top-16 size-40 rounded-full bg-white/15 blur-2xl"
        />
      )}

      {/* Вся плитка — кнопка: по клику открывается разбор цифры. */}
      <button
        type="button"
        onClick={onClick}
        className="relative flex w-full cursor-pointer items-start justify-between gap-3 p-4 text-left"
      >
        <span className="min-w-0">
          <span
            className={cn(
              'block text-xs font-semibold uppercase tracking-wide',
              accent ? 'text-on-brand/80' : 'text-text-faint',
            )}
          >
            {label}
          </span>

          {value !== undefined ? (
            <Money value={value} size="xl" tone={accent ? 'inverse' : tone} />
          ) : (
            <span className="money-display block text-[2rem] leading-none font-bold text-text">
              {plain}
            </span>
          )}

          {/* Подсказка — своей строкой под числом, а не вплотную к сумме. */}
          {hint && (
            <span className="mt-1.5 block">
              <Badge tone="neutral">{hint}</Badge>
            </span>
          )}
        </span>

        <span
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-full [&_svg]:size-5',
            accent
              ? 'bg-white/20 text-on-brand'
              : tone === 'success'
                ? 'bg-success-soft text-success'
                : tone === 'danger'
                  ? 'bg-danger-soft text-danger'
                  : 'bg-brand-soft text-brand-text',
          )}
        >
          {icon}
        </span>
      </button>
    </Card>
  );
}
