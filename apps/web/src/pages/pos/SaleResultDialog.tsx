import { AlertTriangle, CheckCircle2, Loader2, Printer, RotateCcw, ShoppingCart } from 'lucide-react';
import type { CreateSaleInput, SaleDto } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { Button, Dialog, GemGlyph, Money } from '@/shared/ui';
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
        {/* Печать продажи: камень знака «гравируется» золотыми линиями, по
            нему пробегает отблеск. Один раз на продажу — и сразу видно, что
            чек закрыт. */}
        {!failed && (
          <div className="flex justify-center pt-1" data-testid="sale-seal">
            <div className="relative flex size-24 items-center justify-center overflow-hidden rounded-full bg-satin hairline-gold shadow-glow-brand animate-seal">
              <GemGlyph draw className="size-14" strokeWidth={1.1} />
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/80 to-transparent animate-glint"
              />
            </div>
          </div>
        )}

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
          <div className="flex items-baseline justify-between gap-3 rounded-2xl bg-satin px-5 py-5 hairline-gold animate-in-up [animation-delay:0.15s]">
            <span className="text-lg font-semibold text-brand-text">{t('change')}</span>
            {/* Сдача досчитывается от нуля — глаз ловит, что число новое. */}
            <Money value={sale.changeGiven} size="hero" animate={0} />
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

        {/* Чек — сама бумага, без рамки: окно уже и есть лоток. */}
        <div className="animate-in-up [animation-delay:0.25s]">
          <ReceiptView sale={sale} settings={settings} />
        </div>
      </div>
    </Dialog>
  );
}
