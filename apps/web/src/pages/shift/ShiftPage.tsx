import { useState } from 'react';
import { LogOut, Lock } from 'lucide-react';
import { parseMoney, type ShiftDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Dialog,
  Input,
  Money,
  Skeleton,
  toast,
} from '@/shared/ui';
import { useAuthStore } from '@/entities/auth/model';
import { AppearanceCard } from '@/features/appearance/AppearanceCard';
import { BankLogo } from '@/features/payment/bank-logo';
import {
  useCloseShift,
  useCurrentShift,
  useOpenShift,
  useShiftHistory,
} from '@/entities/shift/api';

export default function ShiftPage() {
  const { t } = useTranslation();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const lock = useAuthStore((state) => state.lock);

  const { data: shift, isLoading: shiftLoading } = useCurrentShift();
  const { data: history } = useShiftHistory();
  const openShift = useOpenShift();
  const closeShift = useCloseShift();

  const [openingCash, setOpeningCash] = useState('');
  const [countedCash, setCountedCash] = useState('');
  const [note, setNote] = useState('');
  const [closeOpen, setCloseOpen] = useState(false);
  const [summary, setSummary] = useState<ShiftDto | null>(null);

  // Карточка истории показывает только закрытые смены: открытая в неё не
  // входит, и без этого фильтра рисовалась пустая карточка с заголовком.
  const closedShifts = (history ?? []).filter((entry) => entry.closedAt).slice(0, 10);

  const counted = parseMoney(countedCash) ?? 0;
  const difference = shift ? counted - shift.expectedCash : 0;

  async function handleOpen() {
    try {
      await openShift.mutateAsync({ openingCash: parseMoney(openingCash) ?? 0 });
      setOpeningCash('');
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  async function handleClose() {
    try {
      const closed = await closeShift.mutateAsync({
        countedCash: counted,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setCloseOpen(false);
      setCountedCash('');
      setNote('');
      setSummary(closed);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl p-4 pb-24 lg:p-6">
      <header className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.01em] text-text">
            {t('shift')}
          </h1>
          <p className="text-sm text-text-muted">
            {user?.fullName} · {user?.role === 'OWNER' ? t('roleOwner') : t('roleCashier')}
          </p>
        </div>

        <div className="flex gap-3">
          {user?.hasPin && (
            <Button variant="ghost" size="icon" onClick={lock} aria-label={t('lockScreen')}>
              <Lock />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void logout()}
            aria-label={t('signOut')}
            className="text-danger"
          >
            <LogOut />
          </Button>
        </div>
      </header>

      {/* Пока смена не загружена, неизвестно, открыта ли она. Без заглушки
          страница на мгновение показывала форму «Открыть смену» кассиру,
          у которого смена уже открыта. */}
      {shiftLoading ? (
        <Skeleton className="h-72 w-full rounded-xl" />
      ) : shift ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {t('shiftNumber')} {shift.number}
            </CardTitle>
            <span className="text-sm text-text-muted">
              {new Date(shift.openedAt).toLocaleString('ru-RU', {
                day: '2-digit',
                month: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </CardHeader>

          <CardBody className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              <Stat label={t('salesCount')} value={String(shift.salesCount)} />
              <Stat label={t('revenue')} money={shift.salesTotal} />
              <Stat label={t('cash')} money={shift.cashTotal} />
              <Stat
                label={t('returnsTotal')}
                money={shift.returnsTotal}
                fromDebt={shift.returnsDebtWrittenOff}
              />
              {/* Выдано из ящика на расходы — уже вычтено из суммы в кассе. */}
              {shift.expensesCashCount > 0 && (
                <Stat label={t('expensesCash')} money={shift.expensesCash} />
              )}
              {shift.discountTotal > 0 && (
                <Stat label={t('discount')} money={shift.discountTotal} />
              )}
              {shift.profit !== undefined && (
                <Stat label={t('profit')} money={shift.profit} tone="success" />
              )}
              <CashlessStat shift={shift} />
              <DebtStat shift={shift} />
            </div>

            {/* Главное число смены — на фирменной карточке: с ним кассир
                сверяет ящик. */}
            <div className="relative flex items-baseline justify-between overflow-hidden rounded-2xl bg-brand-gradient px-5 py-5 shadow-glow-brand">
              <span
                aria-hidden
                className="pointer-events-none absolute -right-10 -top-16 size-44 rounded-full bg-white/15 blur-2xl"
              />
              <span className="relative text-base font-semibold text-on-brand/85">
                {t('expectedCash')}
              </span>
              <Money value={shift.expectedCash} size="xl" tone="inverse" className="relative" />
            </div>

            {/* Контуром, а не сплошным золотом: главное на экране — сумма в
                кассе над кнопкой. */}
            <Button variant="gold" size="lg" block onClick={() => setCloseOpen(true)}>
              {t('shiftClose')}
            </Button>
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t('shiftOpen')}</CardTitle>
          </CardHeader>
          <CardBody className="flex flex-col gap-4">
            <p className="text-sm text-text-muted">{t('shiftOpenHint')}</p>

            <Input
              label={t('openingCash')}
              inputMode="decimal"
              value={openingCash}
              onChange={(event) => setOpeningCash(event.target.value)}
              placeholder="0.00"
              trailing={<span className="text-base font-bold">{t('somoni')}</span>}
              big
            />

            <Button
              variant="primary"
              size="lg"
              block
              loading={openShift.isPending}
              onClick={() => void handleOpen()}
            >
              {t('shiftOpen')}
            </Button>
          </CardBody>
        </Card>
      )}

      {closedShifts.length > 0 && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>{t('shiftSummary')}</CardTitle>
          </CardHeader>
          <ul className="divide-y divide-border-base">
            {closedShifts.map((entry) => {
              const gap = (entry.countedCash ?? 0) - entry.expectedCash;
              return (
                <li key={entry.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-text">
                      {t('shiftNumber')} {entry.number} · {entry.cashierName}
                    </p>
                    <p className="text-xs text-text-faint">
                      {new Date(entry.openedAt).toLocaleDateString('ru-RU')} · {t('salesCount')}:{' '}
                      {entry.salesCount}
                    </p>
                  </div>

                  <div className="text-right">
                    <Money value={entry.salesTotal} size="md" />
                    {gap !== 0 && (
                      <p className="text-xs font-semibold">
                        <Money value={gap} size="sm" signed tone={gap < 0 ? 'danger' : 'success'} />
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {/* Тема, язык и свой PIN. Владелец меняет их в настройках, а кассиру
          настройки закрыты — ему карточка нужна здесь. */}
      {user?.role === 'CASHIER' && (
        <div className="mt-4">
          <AppearanceCard />
        </div>
      )}

      {/* Закрытие смены. Расхождение показывается до подтверждения, чтобы
          кассир мог пересчитать деньги, а не узнать о недостаче постфактум. */}
      <Dialog
        open={closeOpen}
        onOpenChange={setCloseOpen}
        title={t('shiftClose')}
        size="sm"
        footer={
          <Button
            variant="primary"
            size="lg"
            block
            loading={closeShift.isPending}
            onClick={() => void handleClose()}
          >
            {t('shiftClose')}
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between rounded-2xl bg-bg-subtle px-4 py-3">
            <span className="text-sm text-text-muted">{t('expectedCash')}</span>
            <Money value={shift?.expectedCash ?? 0} size="lg" />
          </div>

          <Input
            label={t('countedCash')}
            inputMode="decimal"
            value={countedCash}
            onChange={(event) => setCountedCash(event.target.value)}
            placeholder="0.00"
            big
            autoFocus
          />

          {countedCash !== '' && (
            <div
              className={cn(
                'flex items-baseline justify-between rounded-2xl px-4 py-3',
                difference === 0
                  ? 'bg-success-soft'
                  : difference > 0
                    ? 'bg-warning-soft'
                    : 'bg-danger-soft',
              )}
            >
              <span className="text-sm font-semibold">
                {difference === 0
                  ? t('noDifference')
                  : difference > 0
                    ? t('surplus')
                    : t('shortage')}
              </span>
              <Money
                value={difference}
                size="lg"
                signed
                tone={difference === 0 ? 'success' : difference > 0 ? 'warning' : 'danger'}
              />
            </div>
          )}

          <Input
            label={t('shiftNote')}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={t('shiftNote')}
          />
        </div>
      </Dialog>

      {/* Z-отчёт после закрытия. */}
      <Dialog
        open={summary !== null}
        onOpenChange={(open) => !open && setSummary(null)}
        title={t('shiftSummary')}
        size="sm"
        footer={
          <Button variant="primary" size="lg" block onClick={() => setSummary(null)}>
            {t('close')}
          </Button>
        }
      >
        {summary && (
          <div className="grid grid-cols-2 gap-3">
            <Stat label={t('shiftNumber')} value={String(summary.number)} />
            <Stat label={t('salesCount')} value={String(summary.salesCount)} />
            <Stat label={t('revenue')} money={summary.salesTotal} />
            <Stat
              label={t('returnsTotal')}
              money={summary.returnsTotal}
              fromDebt={summary.returnsDebtWrittenOff}
            />
            <Stat label={t('cash')} money={summary.cashTotal} />
            {summary.expensesCashCount > 0 && (
              <Stat label={t('expensesCash')} money={summary.expensesCash} />
            )}
            <CashlessStat shift={summary} />
            <DebtStat shift={summary} />
            <Stat label={t('expectedCash')} money={summary.expectedCash} />
            <Stat label={t('countedCash')} money={summary.countedCash ?? 0} />
            <Stat
              label={t('difference')}
              money={(summary.countedCash ?? 0) - summary.expectedCash}
              signed
              tone={
                (summary.countedCash ?? 0) - summary.expectedCash < 0
                  ? 'danger'
                  : (summary.countedCash ?? 0) > summary.expectedCash
                    ? 'warning'
                    : 'success'
              }
            />
            {summary.profit !== undefined && (
              <Stat label={t('profit')} money={summary.profit} tone="success" />
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}

/**
 * Безнал за смену: общий итог и под ним каждый банк отдельно. Вечером каждый
 * банк сверяется со своей выпиской, поэтому строки с нулём тоже показываются.
 */
function CashlessStat({ shift }: { shift: ShiftDto }) {
  const { t } = useTranslation();

  return (
    <div className="col-span-2 rounded-2xl bg-bg-subtle px-4 py-3" data-testid="cashless-stat">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs font-medium text-text-faint">{t('cashless')}</p>
        <Money value={shift.cashlessTotal} size="lg" />
      </div>

      {shift.cashlessByChannel.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 border-t border-border-strong/50 pt-2">
          {shift.cashlessByChannel.map((row) => (
            <li key={row.channelId} className="flex items-baseline justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 text-sm text-text-muted">
                <BankLogo name={row.name} className="size-5" />
                <span className="truncate">{row.name}</span>
              </span>
              <Money value={row.amount} size="md" tone={row.amount > 0 ? 'default' : 'muted'} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Долги в смене: сколько отдано в долг и сколько принято погашений.
 * Наличные погашения уже в «Должно быть в кассе», безнал — по банкам, для
 * сверки с выпиской. Смена без долгов этот блок не показывает.
 */
function DebtStat({ shift }: { shift: ShiftDto }) {
  const { t } = useTranslation();
  if (shift.debtIssued === 0 && shift.debtRepaidCount === 0) return null;

  return (
    <div className="col-span-2 rounded-2xl bg-bg-subtle px-4 py-3" data-testid="debt-stat">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs font-medium text-text-faint">{t('debtIssued')}</p>
        <Money
          value={shift.debtIssued}
          size="lg"
          tone={shift.debtIssued > 0 ? 'danger' : 'muted'}
        />
      </div>

      {shift.debtRepaidCount > 0 && (
        <ul className="mt-2 flex flex-col gap-1 border-t border-border-strong/50 pt-2">
          <li className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-semibold text-text">{t('debtRepaidShift')}</span>
            <Money
              value={shift.debtRepaidCash + shift.debtRepaidCashless}
              size="md"
              tone="success"
            />
          </li>
          {shift.debtRepaidCash > 0 && (
            <li className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-text-muted">{t('cash')}</span>
              <Money value={shift.debtRepaidCash} size="md" />
            </li>
          )}
          {shift.debtRepaidByChannel.map((row) => (
            <li key={row.channelId} className="flex items-baseline justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 text-sm text-text-muted">
                <BankLogo name={row.name} className="size-5" />
                <span className="truncate">{row.name}</span>
              </span>
              <Money value={row.amount} size="md" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  money,
  tone,
  signed,
  fromDebt = 0,
}: {
  label: string;
  value?: string;
  money?: number;
  tone?: 'success' | 'warning' | 'danger';
  signed?: boolean;
  /**
   * Часть возвратов, погасившая долг по чеку, а не выданная из ящика: без
   * неё кассир не поймёт, почему наличных стало меньше, чем вернули.
   */
  fromDebt?: number;
}) {
  const { t } = useTranslation();
  return (
    <div className="rounded-2xl bg-bg-subtle px-4 py-3">
      <p className="text-xs font-medium text-text-faint">{label}</p>
      {money !== undefined ? (
        <Money value={money} size="lg" tone={tone} signed={signed} />
      ) : (
        <p className="text-xl font-bold nums text-text">{value}</p>
      )}
      {fromDebt > 0 && (
        <p className="text-xs text-text-muted">
          {t('returnsFromDebt')}: <Money value={fromDebt} size="sm" />
        </p>
      )}
    </div>
  );
}
