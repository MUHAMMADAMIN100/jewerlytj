import { Trash2 } from 'lucide-react';
import type { SaleDto } from '@chrono/shared';
import { useTranslation } from '@/shared/lib/i18n';
import { Button, Dialog, Money } from '@/shared/ui';

/**
 * «Удалить чек № 25?» — подтверждение с тем, что именно произойдёт.
 *
 * Удаление меняет деньги смены и склад, поэтому окно говорит об этом прямо,
 * а если чек был «в долг» — называет, чей долг отменится.
 */
export function ConfirmCancelSaleDialog({
  sale,
  busy,
  onOpenChange,
  onConfirm,
}: {
  /** Чек, который собираются удалить; null — окно закрыто. */
  sale: SaleDto | null;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();

  return (
    <Dialog
      open={sale !== null}
      onOpenChange={onOpenChange}
      title={`${t('deleteReceipt')} № ${sale?.number ?? ''}?`}
      size="sm"
      centered
      footer={
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" size="lg" block onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button
            variant="danger"
            size="lg"
            block
            loading={busy}
            onClick={onConfirm}
            data-testid="confirm-cancel-sale"
          >
            <Trash2 />
            {t('delete')}
          </Button>
        </div>
      }
    >
      {sale && (
        <div className="flex flex-col gap-3" data-testid="confirm-cancel-sale-dialog">
          <div className="flex items-baseline justify-between gap-3 rounded-2xl border border-border-base bg-bg/70 px-4 py-3">
            <span className="text-sm text-text-muted">{t('total')}</span>
            <Money value={sale.total} size="lg" currency />
          </div>
          <p className="text-sm text-text-muted">{t('deleteReceiptHint')}</p>
          {sale.debt && (
            <p className="text-sm font-semibold text-warning">
              {t('deleteReceiptDebt')}: {sale.debt.customerName}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
