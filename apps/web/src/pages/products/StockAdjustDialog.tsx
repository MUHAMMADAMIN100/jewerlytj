import { useEffect, useState } from 'react';
import type { AdjustmentReason, ProductDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { Button, Dialog, Input, toast } from '@/shared/ui';
import { useAdjustStock, useProductMovements } from '@/entities/product/api';

/**
 * Корректировка остатка.
 *
 * Вводится новый остаток, а не разница: кассир пересчитывает товар на полке и
 * видит итоговое число, а вычитать в уме — лишний повод ошибиться.
 *
 * Причина обязательна, иначе владелец, разбираясь через неделю, не поймёт,
 * был это брак или недостача.
 */
export function StockAdjustDialog({
  product,
  open,
  onOpenChange,
}: {
  product: ProductDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const adjustStock = useAdjustStock();
  const { data: movements } = useProductMovements(open ? (product?.id ?? null) : null);

  const [newStock, setNewStock] = useState('');
  const [reason, setReason] = useState<AdjustmentReason>('RECOUNT');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open || !product) return;
    setNewStock(String(product.stock));
    setReason('RECOUNT');
    setNote('');
  }, [open, product]);

  if (!product) return null;

  const parsed = Number(newStock);
  const valid = Number.isInteger(parsed) && parsed >= 0;
  const delta = valid ? parsed - product.stock : 0;

  async function handleSubmit() {
    if (!product || !valid || delta === 0) return;

    try {
      await adjustStock.mutateAsync({
        productId: product.id,
        newStock: parsed,
        reason,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(t('saved'));
      onOpenChange(false);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  const reasonLabels: Record<AdjustmentReason, string> = {
    DAMAGE: t('reasonDamage'),
    LOSS: t('reasonLoss'),
    RECOUNT: t('reasonRecount'),
    OTHER: t('reasonOther'),
  };

  const kindLabels: Record<string, string> = {
    PURCHASE: t('purchases'),
    SALE: t('sales'),
    RETURN: t('returnGoods'),
    ADJUSTMENT: t('adjustStock'),
    CANCEL: t('deleteReceipt'),
    ORDER_RESERVE: t('movementOrderReserve'),
    ORDER_RELEASE: t('movementOrderRelease'),
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('adjustStock')}
      description={product.nameRu}
      size="md"
      footer={
        <Button
          variant="primary"
          size="lg"
          block
          disabled={!valid || delta === 0}
          loading={adjustStock.isPending}
          onClick={() => void handleSubmit()}
        >
          {t('save')}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between rounded-2xl border border-border-base bg-bg/70 px-4 py-3">
          <span className="text-sm text-text-muted">{t('currentStock')}</span>
          <span className="text-2xl font-bold nums text-text">{product.stock}</span>
        </div>

        <Input
          label={t('newStock')}
          type="number"
          inputMode="numeric"
          min={0}
          value={newStock}
          onChange={(event) => setNewStock(event.target.value)}
          big
          autoFocus
        />

        {delta !== 0 && valid && (
          <div
            className={cn(
              'rounded-2xl px-4 py-2.5 text-center text-lg font-bold nums',
              delta > 0 ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger',
            )}
          >
            {delta > 0 ? '+' : ''}
            {delta} {t('pieces')}
          </div>
        )}

        {/* Причина — кнопками: вариантов четыре, и одно касание быстрее, чем
            раскрыть список и выбрать в нём. */}
        <div role="group" aria-label={t('adjustReason')} className="flex flex-col gap-1.5">
          <p className="text-sm font-medium text-text-muted">{t('adjustReason')}</p>
          <div className="grid grid-cols-2 gap-3">
            {(Object.keys(reasonLabels) as AdjustmentReason[]).map((value) => (
              <Button
                key={value}
                variant={reason === value ? 'primary' : 'secondary'}
                size="md"
                aria-pressed={reason === value}
                onClick={() => setReason(value)}
              >
                {reasonLabels[value]}
              </Button>
            ))}
          </div>
        </div>

        <Input
          label={t('note')}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder={t('note')}
        />

        {movements && movements.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-semibold text-text-muted">{t('stockHistory')}</p>
            <ul className="divide-y divide-border-base rounded-2xl border border-border-base">
              {movements.slice(0, 12).map((movement) => (
                <li key={movement.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-text">
                      {kindLabels[movement.kind] ?? movement.kind}
                    </p>
                    <p className="truncate text-xs text-text-faint">
                      {new Date(movement.createdAt).toLocaleString('ru-RU', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {movement.reason ? ` · ${movement.reason}` : ''}
                      {movement.userName ? ` · ${movement.userName}` : ''}
                    </p>
                  </div>

                  <div className="text-right">
                    <span
                      className={cn(
                        'text-sm font-bold nums',
                        movement.quantityDelta > 0 ? 'text-success' : 'text-danger',
                      )}
                    >
                      {movement.quantityDelta > 0 ? '+' : ''}
                      {movement.quantityDelta}
                    </span>
                    <p className="text-xs text-text-faint nums">→ {movement.stockAfter}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Dialog>
  );
}
