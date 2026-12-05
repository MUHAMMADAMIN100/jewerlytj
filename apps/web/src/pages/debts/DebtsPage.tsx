import { useEffect, useState } from 'react';
import { AlertTriangle, HandCoins } from 'lucide-react';
import type { DebtDto } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { formatLocalDate } from '@/shared/lib/local-date';
import { countLabel } from '@/shared/lib/plural';
import { PAGE_SIZE, usePageNumber } from '@/shared/lib/use-page';
import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  Money,
  Pagination,
  SearchField,
  SegmentedControl,
  Skeleton,
} from '@/shared/ui';
import { useDebts, type DebtFilter } from '@/entities/debt/api';
import { DebtDetailsDialog, STATUS_LABEL, STATUS_TONE } from './DebtDetailsDialog';

/** «1 долг», «2 долга», «5 долгов». */
function useCountLabel(): (count: number) => string {
  const { t, language } = useTranslation();
  return (count) =>
    countLabel(count, language, { ru: ['долг', 'долга', 'долгов'], tj: t('debtCount') });
}

/**
 * Долги клиентов.
 *
 * Сверху — сколько всего должны и сколько просрочено: владелец видит это
 * первым делом. Ниже список: кто, сколько осталось, до какого числа. Строка
 * открывает окно со всей историей и кнопкой «Погасить».
 */
export default function DebtsPage() {
  const { t } = useTranslation();
  const debtsLabel = useCountLabel();

  const [filter, setFilter] = useState<Exclude<DebtFilter, 'all'>>('open');
  const [rawSearch, setRawSearch] = useState('');
  const [search, setSearch] = useState('');
  const [openDebt, setOpenDebt] = useState<DebtDto | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(rawSearch.trim()), 200);
    return () => clearTimeout(timer);
  }, [rawSearch]);

  // Новый поиск или вкладка — снова с первой страницы.
  const [page, setPage] = usePageNumber(`${filter}|${search}`);
  const { data, isLoading, isPlaceholderData } = useDebts(filter, search, page);
  const stale = rawSearch.trim() !== search || isPlaceholderData;
  const debts = data?.debts ?? [];
  const summary = data?.summary;

  // Открытый долг берётся из свежего списка: после погашения строка и окно
  // показывают одно и то же.
  const currentDebt = openDebt ? (debts.find((debt) => debt.id === openDebt.id) ?? openDebt) : null;

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-inset z-10 bg-surface border-b border-border-base px-4 pt-4 pb-3 lg:px-6 lg:pt-6">
        <h1 className="mb-3 title-display text-[2rem] text-text lg:text-[2.5rem]">
          {t('debts')}
        </h1>

        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchField
            value={rawSearch}
            onValueChange={setRawSearch}
            placeholder={t('debtSearch')}
            aria-label={t('debtSearch')}
            className="md:flex-1"
          />
          <SegmentedControl
            size="sm"
            className="md:w-auto md:min-w-[26rem]"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'open', label: t('debtFilterOpen') },
              { value: 'overdue', label: t('debtFilterOverdue') },
              { value: 'paid', label: t('debtFilterPaid') },
            ]}
          />
        </div>
      </header>

      <div className="flex-1 space-y-4 p-4 pb-24 lg:p-6">
        {/* Сводка: сколько должны и сколько из этого просрочено. Плитка
            просрочки открывает список просроченных. */}
        <div className="grid grid-cols-2 gap-3">
          <Card className="px-4 py-3" data-testid="debts-outstanding">
            <p className="text-sm font-medium text-text-muted">{t('debtTotalOwed')}</p>
            {summary ? (
              <>
                <Money value={summary.outstanding} size="xl" className="money-display" />
                <p className="text-xs text-text-muted">{debtsLabel(summary.openCount)}</p>
              </>
            ) : (
              <Skeleton className="mt-1 h-8 w-28" />
            )}
          </Card>
          <button
            type="button"
            onClick={() => setFilter('overdue')}
            className="cursor-pointer text-left"
            aria-label={t('debtFilterOverdue')}
          >
            <Card
              className={cn(
                'h-full px-4 py-3 transition-shadow hover:shadow-raised',
                summary && summary.overdueCount > 0 && 'border-danger/40 bg-danger-soft',
              )}
            >
              <p className="flex items-center gap-1.5 text-sm font-medium text-text-muted">
                {summary && summary.overdueCount > 0 && (
                  <AlertTriangle className="size-4 text-danger" aria-hidden />
                )}
                {t('debtOverdue')}
              </p>
              {summary ? (
                <>
                  <Money
                    value={summary.overdue}
                    size="xl"
                    tone={summary.overdue > 0 ? 'danger' : 'default'}
                    className="money-display"
                  />
                  <p className="text-xs text-text-muted">{debtsLabel(summary.overdueCount)}</p>
                </>
              ) : (
                <Skeleton className="mt-1 h-8 w-28" />
              )}
            </Card>
          </button>
        </div>

        {isLoading ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-20 w-full rounded-2xl" />
            ))}
          </div>
        ) : debts.length === 0 ? (
          <EmptyState
            icon={<HandCoins />}
            title={search ? t('nothingFound') : t('noDebts')}
            hint={search ? undefined : t('noDebtsHint')}
          />
        ) : (
          <ul
            aria-busy={stale}
            className={cn(
              'stagger flex flex-col gap-3 transition-opacity duration-150',
              stale && 'pointer-events-none opacity-40',
            )}
          >
            {debts.map((debt) => (
              <li key={debt.id}>
                <DebtRow debt={debt} onOpen={() => setOpenDebt(debt)} />
              </li>
            ))}
          </ul>
        )}

        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={data?.total ?? 0}
          onPageChange={setPage}
        />
      </div>

      <DebtDetailsDialog
        debtId={currentDebt?.id ?? null}
        summary={currentDebt}
        open={currentDebt !== null}
        onOpenChange={(open) => !open && setOpenDebt(null)}
      />
    </div>
  );
}

function DebtRow({ debt, onOpen }: { debt: DebtDto; onOpen: () => void }) {
  const { t } = useTranslation();
  const settled = debt.amount - debt.remaining;
  const progress = debt.amount > 0 ? Math.round((settled / debt.amount) * 100) : 100;

  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full cursor-pointer text-left"
      data-testid="debt-row"
    >
      <Card className="px-4 py-3 transition-all hover:border-brand-2/45 hover:shadow-raised">
        <div className="flex items-center gap-3">
          <Avatar name={debt.customerName} className="size-11 shrink-0 rounded-full" />

          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-[15px] font-bold text-text">
              <span className="truncate">{debt.customerName}</span>
              {/* «Не погашен» — обычное состояние, метка нужна только
                  просроченному и закрытому: так имя не обрезается. */}
              {debt.status !== 'OPEN' && (
                <Badge tone={STATUS_TONE[debt.status]} className="shrink-0">
                  {t(STATUS_LABEL[debt.status])}
                </Badge>
              )}
            </p>
            <p className="truncate text-xs text-text-muted nums">
              {debt.customerPhone}
              {' · '}
              {new Date(debt.createdAt).toLocaleString('ru-RU', {
                day: '2-digit',
                month: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              })}
              {' · '}
              {t('receiptNumber')} {debt.saleNumber}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <Money
              value={debt.status === 'PAID' ? debt.amount : debt.remaining}
              size="lg"
              tone={
                debt.status === 'OVERDUE'
                  ? 'danger'
                  : debt.status === 'PAID'
                    ? 'success'
                    : 'default'
              }
            />
            <p
              className={cn(
                'text-xs nums',
                debt.status === 'OVERDUE' ? 'font-semibold text-danger' : 'text-text-muted',
              )}
            >
              {debt.status === 'PAID'
                ? t('debtStatusPaid')
                : debt.dueDate
                  ? `${t('debtDue')}: ${formatLocalDate(debt.dueDate)}`
                  : t('debtNoDue')}
            </p>
          </div>
        </div>

        {/* Сколько уже вернули — полоской: частично погашенный долг виден
            с одного взгляда. */}
        {debt.status !== 'PAID' && settled > 0 && (
          <div
            className="mt-3 h-1.5 overflow-hidden rounded-full bg-bg-subtle"
            role="progressbar"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t('debtPaid')}
          >
            <div className="h-full rounded-full bg-success" style={{ width: `${progress}%` }} />
          </div>
        )}
      </Card>
    </button>
  );
}
