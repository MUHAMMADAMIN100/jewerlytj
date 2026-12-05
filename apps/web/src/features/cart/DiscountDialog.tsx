import { useEffect, useState } from 'react';
import { formatMoney, parseMoney, percentOf, type Diram } from '@chrono/shared';
import { useTranslation } from '@/shared/lib/i18n';
import { Button, Dialog, Input, Money, SegmentedControl } from '@/shared/ui';

/**
 * Скидка — процентом или суммой.
 *
 * Быстрые кнопки на 5, 10, 15 и 20 процентов закрывают почти все случаи
 * торга: точную сумму кассир вводит редко, а нажать одну кнопку у очереди
 * быстрее, чем набрать число.
 */
export function DiscountDialog({
  open,
  onOpenChange,
  title,
  baseAmount,
  currentDiscount,
  currentPercent,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  baseAmount: Diram;
  currentDiscount: Diram;
  /** Процент действующей скидки в сотых долях, если она задана процентом. */
  currentPercent: number | null;
  /** Процент передаётся в сотых долях, либо null, если задана сумма. */
  onApply: (amount: Diram, percentBasisPoints: number | null) => void;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<'percent' | 'amount'>('percent');
  const [amountText, setAmountText] = useState('');
  const [percent, setPercent] = useState(0);

  // Окно открывается в том виде, в каком скидку задали: процент остаётся
  // процентом, сумма — суммой. Без скидки — процент, им торгуются чаще.
  useEffect(() => {
    if (!open) return;
    const byAmount = currentPercent === null && currentDiscount > 0;
    setAmountText(currentDiscount > 0 ? formatMoney(currentDiscount, { grouping: false }) : '');
    setPercent(currentPercent ?? 0);
    setMode(byAmount ? 'amount' : 'percent');
    // Состояние заполняется один раз при открытии, а не на каждое изменение
    // корзины под окном.
  }, [open]);

  const parsedAmount = parseMoney(amountText) ?? 0;
  const previewDiscount =
    mode === 'percent' ? percentOf(baseAmount, Math.min(percent, 10_000)) : parsedAmount;
  const tooBig = previewDiscount > baseAmount;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      size="sm"
      footer={
        <div className="flex gap-3">
          <Button variant="secondary" size="md" block onClick={() => onApply(0, null)}>
            {t('removeDiscount')}
          </Button>

          <Button
            variant="primary"
            size="md"
            block
            disabled={tooBig}
            onClick={() => {
              if (mode === 'percent') onApply(previewDiscount, Math.min(percent, 10_000));
              else onApply(parsedAmount, null);
            }}
          >
            {t('confirm')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between rounded-lg bg-bg-subtle px-4 py-3">
          <span className="text-sm text-text-muted">{t('subtotal')}</span>
          <Money value={baseAmount} size="lg" />
        </div>

        <SegmentedControl
          value={mode}
          onChange={setMode}
          options={[
            { value: 'amount', label: t('discountByAmount') },
            { value: 'percent', label: t('discountByPercent') },
          ]}
        />

        {mode === 'percent' ? (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-4 gap-3">
              {[500, 1000, 1500, 2000].map((value) => (
                <Button
                  key={value}
                  variant={percent === value ? 'primary' : 'secondary'}
                  size="lg"
                  onClick={() => setPercent(value)}
                >
                  {value / 100}%
                </Button>
              ))}
            </div>

            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={100}
              value={percent === 0 ? '' : String(percent / 100)}
              onChange={(event) => {
                const next = Number(event.target.value);
                setPercent(Number.isFinite(next) ? Math.round(next * 100) : 0);
              }}
              placeholder="0"
              trailing={<span className="text-lg font-bold">%</span>}
              big
            />
          </div>
        ) : (
          <Input
            inputMode="decimal"
            value={amountText}
            onChange={(event) => setAmountText(event.target.value)}
            placeholder="0.00"
            trailing={<span className="text-base font-bold">{t('somoni')}</span>}
            big
            autoFocus
          />
        )}

        <div className="flex items-baseline justify-between px-1">
          <span className="text-sm font-medium text-text-muted">{t('total')}</span>
          <Money
            value={Math.max(0, baseAmount - Math.min(previewDiscount, baseAmount))}
            size="xl"
            tone={tooBig ? 'danger' : 'default'}
          />
        </div>

        {tooBig && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {t('discountTooBig')}
          </p>
        )}
      </div>
    </Dialog>
  );
}
