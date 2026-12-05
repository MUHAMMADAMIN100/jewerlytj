import { Trash2 } from 'lucide-react';
import type { ProductDto } from '@chrono/shared';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { Button, Dialog } from '@/shared/ui';

/**
 * «Удалить товар?» — подтверждение перед архивом.
 *
 * Удаление у кассы делается одной рукой и в спешке; лишнее нажатие дешевле,
 * чем товар, пропавший с кассы посреди дня.
 */
export function ConfirmArchiveDialog({
  product,
  busy,
  onOpenChange,
  onConfirm,
}: {
  /** Товар, который собираются удалить; null — окно закрыто. */
  product: ProductDto | null;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();

  return (
    <Dialog
      open={product !== null}
      onOpenChange={onOpenChange}
      title={t('deleteProduct')}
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
            data-testid="confirm-archive"
          >
            <Trash2 />
            {t('delete')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-2" data-testid="confirm-archive-dialog">
        <p className="text-lg font-semibold text-text">{product ? pickName(product) : ''}</p>
        <p className="text-sm text-text-muted">{t('deleteProductHint')}</p>
      </div>
    </Dialog>
  );
}
