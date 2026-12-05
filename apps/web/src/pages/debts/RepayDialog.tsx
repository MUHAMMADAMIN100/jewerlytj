import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { formatMoney, parseMoney, type DebtDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { Button, Dialog, Money, SegmentedControl, toast } from '@/shared/ui';
import { useActivePaymentChannels } from '@/entities/payment-channel/api';
import { BankLogo } from '@/features/payment/bank-logo';
import { useCurrentShift } from '@/entities/shift/api';
import { useRepayDebt } from '@/entities/debt/api';

type Method = 'CASH' | 'CASHLESS';

/**
 * Погашение долга: любая сумма до остатка, наличными или на банк.
 *
 * Деньги принимаются в смену того, кто их взял: наличные ложатся в ящик и
 * попадают в «Должно быть в кассе», поэтому без открытой смены кнопка не
 * работает и окно сразу говорит, куда идти.
 */
export function RepayDialog({
  debt,
  open,
  onOpenChange,
}: {
  debt: DebtDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const { data: channels = [] } = useActivePaymentChannels();
  const { data: shift, isLoading: shiftLoading } = useCurrentShift();
  const repay = useRepayDebt(debt.id);

  const [amountText, setAmountText] = useState('');
  const [method, setMethod] = useState<Method>('CASH');
  const [channelId, setChannelId] = useState<string | null>(null);
  /**
   * Ключ оплаты живёт, пока открыто окно: повтор после обрыва связи уходит
   * с тем же ключом, и сервер не примет одни деньги дважды.
   */
  const paymentId = useRef(crypto.randomUUID());

  useEffect(() => {
    if (!open) return;
    setAmountText('');
    setMethod('CASH');
    setChannelId(null);
    paymentId.current = crypto.randomUUID();
  }, [open]);

  const channel =
    channels.find((item) => item.id === channelId) ??
    (channels.length === 1 ? channels[0] : undefined);
  const amount = parseMoney(amountText) ?? 0;
  const tooMuch = amount > debt.remaining;
  const channelMissing = method === 'CASHLESS' && !channel;
  const noShift = !shiftLoading && !shift;
  const canConfirm = amount > 0 && !tooMuch && !channelMissing && !noShift;

  function handleConfirm() {
    if (!canConfirm) return;
    repay.mutate(
      {
        id: paymentId.current,
        amount,
        method,
        ...(method === 'CASHLESS' && channel ? { channelId: channel.id } : {}),
      },
      {
        onSuccess: (updated) => {
          toast.success(
            updated.remaining === 0
              ? `${updated.customerName} — ${t('debtClosed')}`
              : `${t('repaymentAccepted')}: ${formatMoney(amount, { withCurrency: true })}`,
          );
          onOpenChange(false);
        },
        onError: (error) => toast.error(describeError(error)),
      },
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('repayTitle')}
      description={`${debt.customerName} · ${debt.customerPhone}`}
      size="sm"
      footer={
        <Button
          variant="pay"
          size="xl"
          block
          loading={repay.isPending}
          disabled={!canConfirm}
          onClick={handleConfirm}
        >
          {t('repay')}
          {amount > 0 && !tooMuch ? ` · ${formatMoney(amount, { withCurrency: true })}` : ''}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between rounded-2xl bg-danger-soft px-4 py-3">
          <span className="text-base font-semibold text-text">{t('debtRemaining')}</span>
          <Money value={debt.remaining} size="xl" tone="danger" />
        </div>

        {noShift && (
          <p
            role="alert"
            className="flex items-center gap-2 rounded-2xl bg-warning-soft px-4 py-3 text-sm font-semibold text-warning"
          >
            <AlertTriangle className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">{t('shiftNotOpen')}</span>
            <Link to="/shift" className="shrink-0 underline underline-offset-2">
              {t('shiftOpen')}
            </Link>
          </p>
        )}

        <div className="flex flex-col gap-2">
          <label htmlFor="repay-amount" className="text-sm font-medium text-text-muted">
            {t('repayAmount')}
          </label>
          <div className="flex gap-3">
            <input
              id="repay-amount"
              inputMode="decimal"
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
              placeholder="0.00"
              autoFocus
              className={cn(
                'h-14 min-w-0 flex-1 rounded-xl border border-border-base bg-bg-subtle px-3 text-right',
                'text-2xl font-bold nums text-text',
                'focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25',
                tooMuch && 'border-danger focus:border-danger focus:ring-danger/25',
              )}
            />
            <Button
              variant="secondary"
              size="lg"
              className="h-14 shrink-0"
              onClick={() => setAmountText(formatMoney(debt.remaining, { grouping: false }))}
            >
              {t('repayAll')}
            </Button>
          </div>
          {tooMuch && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {t('repayTooMuch')}: {formatMoney(debt.remaining, { withCurrency: true })}
            </p>
          )}
        </div>

        <SegmentedControl
          value={method}
          onChange={setMethod}
          options={[
            { value: 'CASH', label: t('cash') },
            { value: 'CASHLESS', label: t('cashless') },
          ]}
        />

        {method === 'CASHLESS' && (
          <div role="group" aria-label={t('chooseChannel')} className="flex flex-col gap-2">
            <p className="text-sm font-medium text-text-muted">{t('chooseChannel')}</p>
            {channels.length === 0 ? (
              <p className="text-sm text-text-muted">{t('noChannels')}</p>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {channels.map((item) => {
                  const active = channel?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setChannelId(item.id)}
                      className={cn(
                        'flex h-12 min-w-0 cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 px-3',
                        'text-base font-semibold transition-all duration-150 active:scale-95',
                        active
                          ? 'border-transparent bg-brand-gradient text-on-brand shadow-glow-brand'
                          : 'border-border-base/70 bg-surface text-text shadow-card hover:border-border-strong',
                      )}
                    >
                      <BankLogo name={item.name} className="size-7" />
                      <span className="truncate">{item.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
