import { AlertTriangle, CheckCircle2, Loader2, Printer, RotateCcw, ShoppingCart } from 'lucide-react';
import type { CreateSaleInput, SaleDto } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { Button, Dialog, Money } from '@/shared/ui';
import { useSettings } from '@/entities/settings/api';
import { useSale } from '@/entities/sale/api';
import type { CartSnapshot } from '@/features/cart/model';
import { printReceipt, ReceiptView } from '@/features/receipt/ReceiptView';
import { SmsStatusLine } from '@/features/receipt/SmsStatusLine';

export interface PendingSale {
  sale: SaleDto;
  input: CreateSaleInput;
  /** Корзина перед оплатой — чтобы вернуть её со всеми скидками. */
  cart: CartSnapshot;
  status: 'saving' | 'saved' | 'failed';
  error?: string;
}

/**
 * Итог продажи.
 *
 * Появляется сразу после нажатия «Оплатить», не дожидаясь сервера: кассиру
 * нужно немедленно назвать сдачу, а подтверждение записи придёт через
 * мгновение и покажется полоской сверху.
 */
export function SaleResultDialog({
  pending,
  onClose,
  onRetry,
  onRestoreCart,
}: {
  pending: PendingSale | null;
  onClose: () => void;
  onRetry: () => void;
  onRestoreCart: () => void;
}) {
  const { t } = useTranslation();
  const { data: settings } = useSettings();
  // Судьба смс-чека выясняется уже после записи: свежий чек перечитывается,
  // когда сервер сообщит, что смс ушло или дошло.
  const savedId = pending?.status === 'saved' && pending.sale.sms ? pending.sale.id : null;
  const { data: fresh } = useSale(savedId);

  if (!pending) return null;

  const { sale, status, error } = pending;
  const failed = status === 'failed';

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // Неудавшийся чек нельзя закрыть случайным нажатием мимо окна: иначе
        // продажа тихо потеряется.
        if (!open && !failed) onClose();
      }}
      title={failed ? t('saleFailed') : t('saleCompleted')}
      size="sm"
      footer={
        failed ? (
          <div className="flex flex-col gap-3">
            <Button variant="primary" size="lg" block onClick={onRetry}>
              <RotateCcw />
              {t('saleRetry')}
            </Button>
            <Button variant="secondary" size="lg" block onClick={onRestoreCart}>
              <ShoppingCart />
              {t('restoreCart')}
            </Button>
          </div>
        ) : (
          <div className="flex gap-3">
            <Button variant="secondary" size="lg" block onClick={() => printReceipt()}>
              <Printer />
              {t('print')}
            </Button>
            <Button variant="primary" size="lg" block onClick={onClose}>
              {t('newSale')}
            </Button>
          </div>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <div
          className={cn(
            'flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-semibold',
            failed
              ? 'bg-danger-soft text-danger'
              : status === 'saving'
                ? 'bg-bg-subtle text-text-muted'
                : 'bg-success-soft text-success',
          )}
        >
          {failed ? (
            <AlertTriangle className="size-5 shrink-0" />
          ) : status === 'saving' ? (
            <Loader2 className="size-5 shrink-0 animate-spin" />
          ) : (
            <CheckCircle2 className="size-5 shrink-0" />
          )}

          <span className="min-w-0 flex-1">
            {failed
              ? error
              : status === 'saving'
                ? t('savingSale')
                : `${t('receiptNumber')} ${sale.number}`}
          </span>
        </div>

        {/* Сдача — самое важное число на этом экране, поэтому оно крупнее
            итога чека: именно его кассир называет вслух. */}
        {sale.changeGiven !== null && sale.changeGiven > 0 && (
          <div className="relative flex items-baseline justify-between overflow-hidden rounded-2xl bg-pay-gradient px-5 py-5 shadow-glow-pay">
            <span
              aria-hidden
              className="pointer-events-none absolute -right-10 -top-16 size-44 rounded-full bg-white/15 blur-2xl"
            />
            <span className="relative text-lg font-bold text-on-pay">{t('change')}</span>
            <Money value={sale.changeGiven} size="hero" className="relative text-on-pay" />
          </div>
        )}

        {/* Долг — второе, что кассир должен проговорить: кому и сколько
            записано. Сумма берётся из самого чека. */}
        {sale.debt && (
          <div
            className="flex items-center justify-between gap-3 rounded-2xl bg-danger-soft px-4 py-3"
            data-testid="sale-debt"
          >
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-danger">{t('toDebt')}</span>
              <span className="block truncate text-base font-bold text-text">
                {sale.debt.customerName}
              </span>
            </span>
            <Money
              value={sale.payments.find((payment) => payment.method === 'DEBT')?.amount ?? 0}
              size="xl"
              tone="danger"
            />
          </div>
        )}

        {!failed && sale.sms && <SmsStatusLine sms={fresh?.sms ?? sale.sms} />}

        <div className="overflow-hidden rounded-2xl border border-border-base/70 shadow-card">
          <ReceiptView sale={sale} settings={settings} />
        </div>
      </div>
    </Dialog>
  );
}
