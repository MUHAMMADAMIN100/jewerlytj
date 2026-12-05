import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Banknote, Plus, Trash2, Wallet } from 'lucide-react';
import type { ExpenseDto, ExpenseStatus } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useTranslation, type TranslationKey } from '@/shared/lib/i18n';
import { formatLocalDate, localDate } from '@/shared/lib/local-date';
import { countLabel } from '@/shared/lib/plural';
import { PAGE_SIZE, usePageNumber } from '@/shared/lib/use-page';
import {
  Badge,
  Button,
  Card,
  Chip,
  ChipRow,
  Dialog,
  EmptyState,
  Money,
  Pagination,
  SegmentedControl,
  Skeleton,
  toast,
} from '@/shared/ui';
import { useIsOwner } from '@/entities/auth/model';
import {
  categoryLabel,
  useDeleteExpense,
  useExpenses,
  type ExpensePeriod,
} from '@/entities/expense/api';
import { ExpenseFormDialog } from './ExpenseFormDialog';

type Preset = 'today' | 'yesterday' | 'week' | 'month';

const PRESETS: Array<{ value: Preset; label: TranslationKey }> = [
  { value: 'today', label: 'today' },
  { value: 'yesterday', label: 'yesterday' },
  { value: 'week', label: 'last7Days' },
  { value: 'month', label: 'month' },
];

function isPreset(value: string | null): value is Preset {
  return PRESETS.some((preset) => preset.value === value);
}

/** Границы периода — местные даты по Душанбе, как в отчётах. */
function presetPeriod(preset: Preset): ExpensePeriod {
  switch (preset) {
    case 'today':
      return { from: localDate(), to: localDate() };
    case 'yesterday':
      return { from: localDate(-1), to: localDate(-1) };
    case 'week':
      return { from: localDate(-6), to: localDate() };
    case 'month':
      return { from: localDate(-29), to: localDate() };
  }
}

/** Самый короткий период, в котором видна эта дата. */
function presetFor(date: string): Preset {
  if (date === localDate()) return 'today';
  if (date === localDate(-1)) return 'yesterday';
  return date >= localDate(-6) ? 'week' : 'month';
}

/**
 * Расходы магазина: аренда, зарплата, доставка и прочее.
 *
 * Кассир записывает и видит свои расходы, владелец — все, с тем, кто записал;
 * он же исправляет и удаляет. Удалённые уходят на свою вкладку и в суммы не
 * входят. Под периодом — сколько расходов и на какую сумму: считает сервер по
 * всем строкам периода, а не только по странице на экране.
 */
export default function ExpensesPage() {
  const { t, language } = useTranslation();
  const isOwner = useIsOwner();

  // Период может прийти из адреса: «Открыть расходы» в отчётах.
  const [params] = useSearchParams();
  const [preset, setPreset] = useState<Preset>(() => {
    const fromUrl = params.get('period');
    if (isPreset(fromUrl)) return fromUrl;
    // Кассиру важен сегодняшний день, владельцу — картина за месяц.
    return isOwner ? 'month' : 'today';
  });
  const [status, setStatus] = useState<ExpenseStatus>('ACTIVE');
  /** Окно расхода: новый (null) или правка владельцем. */
  const [editing, setEditing] = useState<{ expense: ExpenseDto | null } | null>(null);
  const [deleting, setDeleting] = useState<ExpenseDto | null>(null);
  const deleteExpense = useDeleteExpense();

  const period = presetPeriod(preset);
  const [page, setPage] = usePageNumber(`${status}|${period.from}|${period.to}`);
  const { data, isLoading, isPlaceholderData } = useExpenses(status, period, page);
  const expenses = data?.items ?? [];
  const counts = data?.counts;

  const tab = (value: ExpenseStatus, label: string) => ({
    value,
    label: (
      <span className="inline-flex items-center gap-1.5">
        {label}
        {counts && counts[value] > 0 && (
          <span className="rounded-full bg-bg-subtle px-1.5 text-xs font-bold nums text-text-muted">
            {counts[value]}
          </span>
        )}
      </span>
    ),
  });

  function handleSaved(expense: ExpenseDto) {
    setEditing(null);
    setStatus('ACTIVE');
    setPage(1);
    // Записанный задним числом расход должен оказаться перед глазами.
    if (expense.spentOn < period.from || expense.spentOn > period.to) {
      setPreset(presetFor(expense.spentOn));
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deleteExpense.mutateAsync(deleting.id);
      toast.success(t('expenseDeleted'));
      setDeleting(null);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  const openNew = () => setEditing({ expense: null });

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-inset z-10 bg-surface border-b border-border-base px-4 pt-4 pb-3 lg:px-6 lg:pt-6">
        <div className={cn('flex items-center justify-between gap-3', isOwner && 'mb-3')}>
          <h1 className="title-display text-[2rem] text-text lg:text-[2.5rem]">
            {t('expenses')}
          </h1>
          <Button
            variant="primary"
            size="md"
            aria-label={t('expenseNew')}
            onClick={openNew}
            data-testid="new-expense"
          >
            <Plus />
            <span className="hidden sm:inline">{t('expenseNew')}</span>
          </Button>
        </div>

        {/* Удалённые видит только владелец: только он и удаляет. */}
        {isOwner && (
          <SegmentedControl
            size="sm"
            className="md:w-auto md:min-w-[20rem]"
            value={status}
            onChange={setStatus}
            options={[tab('ACTIVE', t('expenses')), tab('DELETED', t('expenseTabDeleted'))]}
          />
        )}
      </header>

      <div className="flex flex-1 flex-col gap-4 p-4 pb-24 lg:p-6">
        <ChipRow label={t('period')}>
          {PRESETS.map((item) => (
            <Chip
              key={item.value}
              active={preset === item.value}
              onClick={() => setPreset(item.value)}
            >
              {t(item.label)}
            </Chip>
          ))}
        </ChipRow>

        <div
          className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-text-muted"
          data-testid="expenses-summary"
          aria-live="polite"
        >
          {data ? (
            <>
              <span>
                {t('salesFound')}:{' '}
                <b className="font-semibold text-text">
                  {countLabel(data.total, language, {
                    ru: ['расход', 'расхода', 'расходов'],
                    tj: t('expenseCount'),
                  })}
                </b>
              </span>
              <span aria-hidden>·</span>
              <Money value={data.sum} currency className="font-semibold text-text" />
            </>
          ) : (
            <Skeleton className="h-5 w-48" />
          )}
        </div>

        {isLoading ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-20 w-full rounded-2xl" />
            ))}
          </div>
        ) : expenses.length === 0 ? (
          <EmptyState
            icon={<Wallet />}
            title={status === 'DELETED' ? t('expenseNoneDeleted') : t('expenseNone')}
            hint={status === 'DELETED' ? undefined : t('expenseNoneHint')}
            action={
              status === 'ACTIVE' ? (
                <Button variant="primary" size="lg" onClick={openNew}>
                  <Plus />
                  {t('expenseNew')}
                </Button>
              ) : undefined
            }
          />
        ) : (
          // Пока грузится другой период или страница, прежний список
          // приглушён и не нажимается.
          <ul
            aria-busy={isPlaceholderData}
            className={cn(
              'stagger flex flex-col gap-3 transition-opacity duration-150',
              isPlaceholderData && 'pointer-events-none opacity-40',
            )}
          >
            {expenses.map((expense) => (
              <li key={expense.id}>
                <ExpenseRow
                  expense={expense}
                  isOwner={isOwner}
                  // Исправляет владелец, и только действующие расходы.
                  onOpen={
                    isOwner && !expense.deletedAt ? () => setEditing({ expense }) : undefined
                  }
                />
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

      <ExpenseFormDialog
        open={editing !== null}
        expense={editing?.expense ?? null}
        onOpenChange={(open) => !open && setEditing(null)}
        onSaved={handleSaved}
        // Окно правки закрывается: подтверждение не встаёт вторым окном
        // поверх первого.
        onDelete={(expense) => {
          setEditing(null);
          setDeleting(expense);
        }}
      />

      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`${t('expenseDelete')}?`}
        size="sm"
        centered
        footer={
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" size="lg" block onClick={() => setDeleting(null)}>
              {t('cancel')}
            </Button>
            <Button
              variant="danger"
              size="lg"
              block
              loading={deleteExpense.isPending}
              onClick={() => void confirmDelete()}
              data-testid="confirm-delete-expense"
            >
              <Trash2 />
              {t('delete')}
            </Button>
          </div>
        }
      >
        {deleting && (
          <div className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3 rounded-2xl border border-border-base bg-bg/70 px-4 py-3">
              <span className="min-w-0 truncate text-sm text-text-muted">
                {categoryLabel(deleting.category, t)}
              </span>
              <Money value={deleting.amount} size="lg" currency />
            </div>
            <p className="text-sm text-text-muted">{t('expenseDeleteHint')}</p>
            {deleting.shiftId && (
              <p className="text-sm font-semibold text-warning">{t('expenseDeleteCashHint')}</p>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}

/** Время удаления — по часам устройства, как время заказа. */
function formatMoment(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function ExpenseRow({
  expense,
  isOwner,
  onOpen,
}: {
  expense: ExpenseDto;
  isOwner: boolean;
  /** Нет — строка только для чтения: у кассира и у удалённых. */
  onOpen?: () => void;
}) {
  const { t } = useTranslation();
  const deleted = expense.deletedAt !== null;
  const fromCash = expense.shiftId !== null;
  const meta = [
    formatLocalDate(expense.spentOn),
    isOwner ? `${t('expenseRecordedBy')}: ${expense.createdByName}` : null,
    expense.shiftNumber !== null ? `${t('shiftNumber')} ${expense.shiftNumber}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  // Сумма — в первой строке, рядом со статьёй: комментарию и тому, кто
  // записал, остаётся вся ширина, и на узком телефоне они не обрезаются.
  const card = (
    <Card
      className={cn(
        'flex items-start gap-3 px-4 py-3',
        onOpen && 'transition-all hover:border-brand-2/45 hover:shadow-raised',
      )}
    >
      <span
        className={cn(
          'flex size-11 shrink-0 items-center justify-center rounded-2xl',
          deleted
            ? 'bg-bg-subtle text-text-faint'
            : fromCash
              ? 'bg-brand-soft text-brand-text'
              : 'bg-bg-subtle text-text-muted',
        )}
      >
        {fromCash ? (
          <Banknote className="size-5" aria-hidden />
        ) : (
          <Wallet className="size-5" aria-hidden />
        )}
      </span>

      <span className={cn('min-w-0 flex-1', deleted && 'opacity-60')}>
        <span className="flex items-start justify-between gap-3">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-bold text-text">
            <span className="min-w-0 wrap-break-word">{categoryLabel(expense.category, t)}</span>
            <Badge tone={fromCash ? 'brand' : 'neutral'}>
              {fromCash ? t('expenseFromCash') : t('expenseNotFromCash')}
            </Badge>
          </span>
          <Money
            value={expense.amount}
            size="lg"
            className={cn('shrink-0 leading-snug', deleted && 'line-through')}
          />
        </span>
        {expense.comment && (
          <span className="mt-0.5 line-clamp-2 text-sm wrap-break-word text-text-muted">
            {expense.comment}
          </span>
        )}
        <span className="mt-0.5 block text-xs wrap-break-word text-text-faint nums">{meta}</span>
        {deleted && (
          <span className="block text-xs wrap-break-word text-text-faint nums">
            {t('receiptCanceledBy')}: {expense.deletedByName} · {formatMoment(expense.deletedAt!)}
          </span>
        )}
      </span>
    </Card>
  );

  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      className="w-full cursor-pointer text-left"
      data-testid="expense-row"
    >
      {card}
    </button>
  ) : (
    <div data-testid="expense-row">{card}</div>
  );
}
