import { Minus, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SaleDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { Button, Dialog, Input, Money, toast } from '@/shared/ui';
import { useCreateReturn } from '@/entities/sale/api';
import { useDebt } from '@/entities/debt/api';

/**
 * Возврат товара по чеку.
 *
 * Количество к возврату ограничено тем, что ещё не возвращено: позиция могла
 * быть частично возвращена раньше, и сервер такой возврат отклонит — лучше не
 * доводить до отказа, а показать доступное число сразу.
 */
export function ReturnDialog({
  sale,
  open,
  onOpenChange,
}: {
  sale: SaleDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const createReturn = useCreateReturn();
  // Чек «в долг»: возврат сначала гасит остаток долга, и кассиру нужно
  // знать заранее, сколько из суммы выдавать из ящика.
  const { data: debt } = useDebt(open ? (sale?.debt?.id ?? null) : null);

  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!open) return;
    setQuantities({});
    setReason('');
  }, [open]);

  if (!sale) return null;

  const returnable = sale.items.filter((item) => item.quantity - item.returnedQuantity > 0);

  const total = returnable.reduce((sum, item) => {
    const quantity = quantities[item.id] ?? 0;
    if (quantity === 0) return sum;
    return sum + Math.round((item.total * quantity) / item.quantity);
  }, 0);

  const selectedCount = Object.values(quantities).filter((value) => value > 0).length;
  const debtWriteOff = debt ? Math.min(total, debt.remaining) : 0;

  function setQuantity(itemId: string, value: number, max: number) {
    setQuantities((current) => ({ ...current, [itemId]: Math.max(0, Math.min(value, max)) }));
  }

  async function handleSubmit() {
    if (!sale || selectedCount === 0) return;

    try {
      await createReturn.mutateAsync({
        id: crypto.randomUUID(),
        saleId: sale.id,
        items: Object.entries(quantities)
          .filter(([, quantity]) => quantity > 0)
          .map(([saleItemId, quantity]) => ({ saleItemId, quantity })),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });

      toast.success(t('returnCreated'));
      onOpenChange(false);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('returnGoods')}
      description={`${t('receiptNumber')} ${sale.number}`}
      size="md"
      footer={
        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <span className="text-base font-semibold text-text-muted">{t('refundTotal')}</span>
            <Money value={total} size="xl" tone={total > 0 ? 'danger' : 'muted'} />
          </div>

          {debtWriteOff > 0 && (
            <div className="flex flex-col gap-1 rounded-2xl bg-warning-soft px-4 py-3 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-text">{t('returnDebtWriteOff')}</span>
                <Money value={debtWriteOff} className="font-semibold" />
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-semibold text-text">{t('returnCashOut')}</span>
                <Money value={total - debtWriteOff} className="font-bold" />
              </div>
            </div>
          )}

          <Button
            variant="danger"
            size="lg"
            block
            disabled={selectedCount === 0}
            loading={createReturn.isPending}
            onClick={() => void handleSubmit()}
          >
            {t('makeReturn')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {returnable.length === 0 ? (
          <p className="py-6 text-center text-sm text-text-muted">{t('alreadyReturned')}</p>
        ) : (
          <ul className="divide-y divide-border-base">
            {returnable.map((item) => {
              const max = item.quantity - item.returnedQuantity;
              const quantity = quantities[item.id] ?? 0;

              return (
                <li key={item.id} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold text-text">{item.nameRu}</p>
                    <p className="text-xs text-text-faint">
                      <Money value={item.unitPrice} size="sm" tone="muted" /> · {t('soldQuantity')}{' '}
                      {item.quantity}
                      {item.returnedQuantity > 0 && (
                        <span className="text-danger">
                          , {t('returnedQuantity')} {item.returnedQuantity}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 rounded-full bg-bg-subtle p-1">
                    <button
                      type="button"
                      onClick={() => setQuantity(item.id, quantity - 1, max)}
                      aria-label={`${t('quantity')} −1`}
                      className="flex size-10 cursor-pointer items-center justify-center rounded-full text-text-muted transition-colors hover:bg-surface hover:text-text active:scale-90"
                    >
                      <Minus className="size-4" />
                    </button>

                    <span
                      className={cn(
                        'min-w-8 text-center text-lg font-bold nums',
                        quantity > 0 ? 'text-danger' : 'text-text-faint',
                      )}
                    >
                      {quantity}
                    </span>

                    <button
                      type="button"
                      onClick={() => setQuantity(item.id, quantity + 1, max)}
                      aria-label={`${t('quantity')} +1`}
                      className="flex size-10 cursor-pointer items-center justify-center rounded-full text-text-muted transition-colors hover:bg-surface hover:text-text active:scale-90"
                    >
                      <Plus className="size-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <Input
          label={t('returnReason')}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t('returnReason')}
        />
      </div>
    </Dialog>
  );
}
