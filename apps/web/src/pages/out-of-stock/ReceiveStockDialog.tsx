import { useEffect, useRef, useState, type FormEvent } from 'react';
import { formatMoney, parseMoney, type ProductDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { Button, Dialog, Input, Money, toast } from '@/shared/ui';
import { useIsOwner } from '@/entities/auth/model';
import { ProductThumb } from '@/entities/product/ProductThumb';
import { useCreatePurchase } from '@/entities/sale/api';

const FORM_ID = 'receive-stock-form';

/**
 * Приход одного товара прямо из «Нет в наличии».
 *
 * Это обычный приход с одной строкой: он появляется в «Приходе» с тем, кто
 * его внёс, и пересчитывает закупочную цену. Поставщика, как и в «Приходе»,
 * не вводят. Правила цены те же: владельцу
 * подставляется прежняя, кассир вводит её с накладной, и без цены приход у
 * него не проводится — ноль занизил бы себестоимость.
 */
export function ReceiveStockDialog({
  product,
  onClose,
}: {
  /** null — окно закрыто. */
  product: ProductDto | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const createPurchase = useCreatePurchase();
  const quantityRef = useRef<HTMLInputElement>(null);

  const [quantity, setQuantity] = useState('1');
  const [cost, setCost] = useState('');
  const [errors, setErrors] = useState<{ quantity?: string; cost?: string }>({});

  // Каждый товар — с чистой формы. Остаток того же товара может поменяться
  // по событию склада, пока окно открыто, — введённое при этом не теряется.
  const productId = product?.id ?? null;
  useEffect(() => {
    if (!product) return;
    setQuantity('1');
    setCost(
      product.averageCost !== undefined && product.averageCost > 0
        ? formatMoney(product.averageCost, { grouping: false })
        : '',
    );
    setErrors({});
    // Только при открытии для другого товара: сам товар в зависимостях
    // сбрасывал бы форму на каждое событие склада.
  }, [productId]);

  const count = Number(quantity);
  const quantityValid = Number.isInteger(count) && count >= 1 && count <= 100_000;
  const unitCost = cost.trim() === '' ? 0 : parseMoney(cost);
  const total = quantityValid && unitCost !== null ? count * unitCost : 0;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!product || createPurchase.isPending) return;

    const next: typeof errors = {};
    if (!quantityValid) next.quantity = t('receiveQuantityInvalid');
    // Непонятное число — ошибка у всех; пустая цена — только у кассира.
    if (unitCost === null || (!isOwner && unitCost <= 0)) next.cost = t('purchaseCostRequired');
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    try {
      await createPurchase.mutateAsync({
        items: [{ productId: product.id, quantity: count, unitCost: unitCost ?? 0 }],
      });
      toast.success(`${t('purchaseSaved')}: ${pickName(product)} · ${count} ${t('pieces')}`);
      onClose();
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  const category = product?.categoryNameRu
    ? pickName({
        nameRu: product.categoryNameRu,
        nameTj: product.categoryNameTj ?? product.categoryNameRu,
      })
    : null;

  return (
    <Dialog
      open={product !== null}
      onOpenChange={(open) => !open && onClose()}
      title={t('receiveStock')}
      size="sm"
      initialFocus={quantityRef}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" size="lg" block onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            variant="primary"
            size="lg"
            block
            loading={createPurchase.isPending}
          >
            {t('postPurchase')}
          </Button>
        </div>
      }
    >
      {product && (
        <form
          id={FORM_ID}
          onSubmit={(event) => void handleSubmit(event)}
          className="flex flex-col gap-4"
          data-testid="receive-stock"
          noValidate
        >
          <div className="flex items-center gap-3">
            <ProductThumb
              photoId={product.photoIds[0]}
              name={pickName(product)}
              colorKey={product.categoryId}
              className="size-14 text-xl"
              zoomable
            />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold leading-snug wrap-break-word text-text">
                {pickName(product)}
              </p>
              <p className="mt-0.5 truncate text-xs text-text-faint">
                <span className="nums">{product.barcode}</span>
                {category && ` · ${category}`}
              </p>
              {/* Продали больше, чем числилось: одной штуки может не хватить,
                  чтобы товар снова появился в наличии. */}
              {product.stock < 0 && (
                <p className="mt-0.5 text-xs font-semibold text-danger">
                  {t('stockNow')}: <span className="nums">{`−${-product.stock}`}</span>{' '}
                  {t('pieces')}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              ref={quantityRef}
              label={t('quantity')}
              type="number"
              inputMode="numeric"
              min={1}
              value={quantity}
              onChange={(event) => {
                setQuantity(event.target.value);
                setErrors((current) => ({ ...current, quantity: undefined }));
              }}
              // Сразу выделено: новое число печатается поверх единицы.
              onFocus={(event) => event.currentTarget.select()}
              error={errors.quantity}
              className="nums"
            />
            <Input
              label={t('costPrice')}
              inputMode="decimal"
              value={cost}
              onChange={(event) => {
                setCost(event.target.value);
                setErrors((current) => ({ ...current, cost: undefined }));
              }}
              placeholder="0.00"
              error={errors.cost}
              className="nums"
            />
          </div>

          <div className="flex items-baseline justify-between gap-3 border-t border-border-base/70 pt-3">
            <span className="text-base font-semibold text-text-muted">{t('total')}</span>
            <Money value={total} size="xl" />
          </div>
        </form>
      )}
    </Dialog>
  );
}
