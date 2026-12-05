import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { formatMoney, normalizeForSearch, parseMoney, type ExpenseDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { useTranslation } from '@/shared/lib/i18n';
import { localDate } from '@/shared/lib/local-date';
import { Badge, Button, Dialog, Input, SegmentedControl, Select, toast } from '@/shared/ui';
import { useIsOwner } from '@/entities/auth/model';
import {
  categoryLabel,
  useCreateExpense,
  useCreateExpenseCategory,
  useExpenseCategories,
  useUpdateExpense,
} from '@/entities/expense/api';
import { useCurrentShift } from '@/entities/shift/api';

type Source = 'cash' | 'other';

/**
 * Запись расхода и его правка владельцем.
 *
 * «Из кассы» — наличные из ящика открытой смены: окно сразу показывает,
 * сколько там по расчёту, и не даёт выдать больше. Дату задним числом
 * ставит только владелец и только расходу не из кассы. Своя статья
 * добавляется прямо здесь, не уходя из формы.
 */
export function ExpenseFormDialog({
  open,
  expense,
  onOpenChange,
  onSaved,
  onDelete,
}: {
  open: boolean;
  /** null — новый расход. */
  expense: ExpenseDto | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (expense: ExpenseDto) => void;
  onDelete: (expense: ExpenseDto) => void;
}) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const { data: categories = [] } = useExpenseCategories();
  const { data: shift, isLoading: shiftLoading } = useCurrentShift();
  const createExpense = useCreateExpense();
  const updateExpense = useUpdateExpense();
  const createCategory = useCreateExpenseCategory();

  const [amountText, setAmountText] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [comment, setComment] = useState('');
  const [spentOn, setSpentOn] = useState(localDate());
  /** null — не выбрано: кассиру с открытой сменой — «Из кассы», остальным — нет. */
  const [sourceChoice, setSourceChoice] = useState<Source | null>(null);
  const [addingCategory, setAddingCategory] = useState(false);
  const [categoryName, setCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState<string | undefined>();
  /**
   * Ключ записи живёт, пока открыто окно: повтор после обрыва связи уходит
   * с тем же ключом, и сервер не запишет расход дважды.
   */
  const recordId = useRef(crypto.randomUUID());

  useEffect(() => {
    if (!open) return;
    setAmountText(expense ? formatMoney(expense.amount, { grouping: false }) : '');
    setCategoryId(expense?.category.id ?? '');
    setComment(expense?.comment ?? '');
    setSpentOn(expense?.spentOn ?? localDate());
    setSourceChoice(null);
    setAddingCategory(false);
    setCategoryName('');
    setCategoryError(undefined);
    recordId.current = crypto.randomUUID();
  }, [open, expense]);

  const editing = expense !== null;
  const source: Source = editing
    ? expense.shiftId
      ? 'cash'
      : 'other'
    : (sourceChoice ?? (!isOwner && shift ? 'cash' : 'other'));
  const fromCash = source === 'cash';
  const amount = parseMoney(amountText) ?? 0;
  const noShift = !editing && fromCash && !shiftLoading && !shift;
  // Сколько можно выдать сейчас. При правке деньги уже вынуты из ящика
  // другой, возможно, смены — её остаток проверит сервер.
  const cashLeft = !editing && fromCash && shift ? shift.expectedCash : null;
  const tooMuch = cashLeft !== null && amount > cashLeft;
  const canSave = amount > 0 && categoryId !== '' && !tooMuch && !noShift;
  const busy = createExpense.isPending || updateExpense.isPending;

  function chooseSource(next: Source) {
    setSourceChoice(next);
    // Расход из кассы бывает только сегодняшним.
    if (next === 'cash') setSpentOn(localDate());
  }

  async function addCategory() {
    const name = categoryName.trim();
    if (name.length < 2) {
      setCategoryError(t('expenseCategoryShort'));
      return;
    }
    // Такая статья уже есть — готовая или своя: она просто выбирается, а не
    // заводится второй раз. Сравнение — с названием и с подписью на языке
    // интерфейса: «аренда» находит «Аренду», на таджикском «иҷора» — её же.
    const wanted = normalizeForSearch(name);
    const existing = categories.find(
      (category) =>
        normalizeForSearch(category.name) === wanted ||
        normalizeForSearch(categoryLabel(category, t)) === wanted,
    );
    if (existing) {
      setCategoryId(existing.id);
      setAddingCategory(false);
      setCategoryName('');
      setCategoryError(undefined);
      return;
    }
    try {
      const created = await createCategory.mutateAsync({ name });
      setCategoryId(created.id);
      setAddingCategory(false);
      setCategoryName('');
      setCategoryError(undefined);
    } catch (error) {
      setCategoryError(describeError(error));
    }
  }

  function onCategoryKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void addCategory();
  }

  async function save() {
    if (!canSave || busy) return;
    const fields = {
      amount,
      categoryId,
      ...(comment.trim() ? { comment: comment.trim() } : {}),
      // Дату шлёт только владелец; кассиру сервер ставит сегодняшнюю.
      ...(isOwner ? { spentOn } : {}),
    };
    try {
      const saved = editing
        ? await updateExpense.mutateAsync({ id: expense.id, input: fields })
        : await createExpense.mutateAsync({ id: recordId.current, fromCash, ...fields });
      toast.success(
        `${editing ? t('expenseUpdated') : t('expenseSaved')}: ${formatMoney(saved.amount, {
          withCurrency: true,
        })}`,
      );
      onSaved(saved);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  const saveButton = (
    <Button
      variant="primary"
      size="lg"
      block
      loading={busy}
      disabled={!canSave}
      onClick={() => void save()}
      data-testid="save-expense"
    >
      {editing ? t('save') : t('expenseSave')}
      {!editing && amount > 0 && !tooMuch
        ? ` · ${formatMoney(amount, { withCurrency: true })}`
        : ''}
    </Button>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? t('expenseEdit') : t('expenseNew')}
      size="sm"
      footer={
        editing ? (
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="dangerSoft"
              size="lg"
              block
              onClick={() => onDelete(expense)}
              data-testid="delete-expense"
            >
              <Trash2 />
              {t('delete')}
            </Button>
            {saveButton}
          </div>
        ) : (
          saveButton
        )
      }
    >
      <div className="flex flex-col gap-4" data-testid="expense-form">
        <Input
          label={t('expenseAmount')}
          inputMode="decimal"
          value={amountText}
          onChange={(event) => setAmountText(event.target.value)}
          placeholder="0.00"
          trailing={<span className="text-base font-bold">{t('somoni')}</span>}
          big
          autoFocus={!editing}
          error={
            tooMuch
              ? `${t('expenseCashTooMuch')} ${formatMoney(Math.max(cashLeft ?? 0, 0), {
                  withCurrency: true,
                })}`
              : undefined
          }
          data-testid="expense-amount"
        />

        <div className="flex flex-col gap-2">
          <Select
            label={t('expenseCategory')}
            value={categoryId}
            onValueChange={(id) => {
              setCategoryId(id);
              // Статью выбрали из списка — поле для своей больше не нужно.
              setAddingCategory(false);
              setCategoryError(undefined);
            }}
            placeholder={t('expenseCategoryPick')}
            options={categories.map((category) => ({
              value: category.id,
              label: categoryLabel(category, t),
            }))}
          />
          {isOwner &&
            (addingCategory ? (
              <div className="flex items-start gap-3 animate-in-fade">
                <Input
                  label={t('expenseCategoryName')}
                  value={categoryName}
                  onChange={(event) => {
                    setCategoryName(event.target.value);
                    setCategoryError(undefined);
                  }}
                  onKeyDown={onCategoryKey}
                  placeholder={t('expenseCategoryNamePlaceholder')}
                  maxLength={40}
                  error={categoryError}
                  autoFocus
                  data-testid="expense-category-name"
                />
                {/* Вровень с полем: над ним подпись высотой 26 px. */}
                <Button
                  variant="secondary"
                  size="md"
                  className="mt-6.5 shrink-0"
                  loading={createCategory.isPending}
                  onClick={() => void addCategory()}
                  data-testid="add-expense-category"
                >
                  {t('add')}
                </Button>
              </div>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="self-start text-brand-text"
                onClick={() => setAddingCategory(true)}
                data-testid="new-expense-category"
              >
                <Plus />
                {t('expenseCategoryAdd')}
              </Button>
            ))}
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-text-muted">{t('expenseSource')}</p>
          {editing ? (
            // Источник денег записан раз и навсегда: касса смены уже
            // сверялась с ним.
            <p className="flex flex-wrap items-center gap-2">
              <Badge tone={fromCash ? 'brand' : 'neutral'}>
                {fromCash ? t('expenseFromCash') : t('expenseNotFromCash')}
              </Badge>
              {expense.shiftNumber !== null && (
                <span className="text-sm text-text-muted">
                  {t('shiftNumber')} {expense.shiftNumber}
                </span>
              )}
            </p>
          ) : (
            <>
              <SegmentedControl
                value={source}
                onChange={chooseSource}
                options={[
                  { value: 'cash', label: t('expenseFromCash') },
                  { value: 'other', label: t('expenseNotFromCash') },
                ]}
              />
              <p className="text-sm text-text-faint">
                {fromCash ? t('expenseFromCashHint') : t('expenseNotFromCashHint')}
              </p>
            </>
          )}

          {cashLeft !== null && (
            <div
              className="flex items-baseline justify-between gap-3 rounded-2xl border border-border-base bg-bg/70 px-4 py-3"
              data-testid="expense-cash-left"
            >
              <span className="text-sm text-text-muted">{t('expenseCashLeft')}</span>
              <span className="nums text-lg font-semibold text-text">
                {formatMoney(cashLeft, { withCurrency: true })}
              </span>
            </div>
          )}

          {noShift && (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-2xl bg-warning-soft px-4 py-3 text-sm font-semibold text-warning"
            >
              <AlertTriangle className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">{t('expenseNeedsShift')}</span>
              <Link to="/shift" className="shrink-0 underline underline-offset-2">
                {t('shiftOpen')}
              </Link>
            </p>
          )}
        </div>

        {isOwner && (
          <Input
            type="date"
            label={t('expenseDate')}
            value={spentOn}
            // Задним числом — в пределах «Месяца», иначе расход не увидеть.
            min={editing && expense.spentOn < localDate(-29) ? expense.spentOn : localDate(-29)}
            max={localDate()}
            disabled={fromCash}
            hint={
              fromCash ? (editing ? t('expenseCashDateFixed') : t('expenseCashToday')) : undefined
            }
            onChange={(event) => setSpentOn(event.target.value || localDate())}
            data-testid="expense-date"
          />
        )}

        <Input
          label={t('expenseComment')}
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          placeholder={t('expenseCommentPlaceholder')}
          maxLength={200}
          data-testid="expense-comment"
        />
      </div>
    </Dialog>
  );
}
