import { useRef } from 'react';
import { ShoppingCart } from 'lucide-react';
import type { ProductDto } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { Button, Dialog, Money } from '@/shared/ui';
import { ProductThumb } from '@/entities/product/ProductThumb';
import { stockLevel } from '@/entities/product/stock-level';
import { useCartStore } from '@/features/cart/model';
import { Fact } from '@/pages/products/ProductDetailsDialog';

/**
 * Товар, найденный сканером на кассе.
 *
 * Скан сам товар в корзину не кладёт: сначала видно, что нашлось, и уже
 * потом — «В корзину» или «Закрыть». Так можно просто узнать цену. Камера и
 * проводной сканер ведут сюда одинаково.
 *
 * Фокус сразу на «В корзину»: у компьютера со сканером товар кладётся
 * клавишей Enter, Esc закрывает окно. Enter самого сканера кнопку не нажмёт —
 * его перехватывает обработчик сканера, и следующий скан просто покажет в
 * окне другой товар.
 */
export function ScannedProductDialog({
  product,
  onAdd,
  onClose,
}: {
  /** null — окно закрыто. */
  product: ProductDto | null;
  onAdd: (product: ProductDto) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const addRef = useRef<HTMLButtonElement>(null);
  const inCart = useCartStore(
    (state) => state.items.find((item) => item.productId === product?.id)?.quantity ?? 0,
  );

  const level = product ? stockLevel(product) : 'ok';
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
      title={t('product')}
      size="sm"
      initialFocus={addRef}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" size="lg" block onClick={onClose}>
            {t('close')}
          </Button>
          <Button
            ref={addRef}
            variant="primary"
            size="lg"
            block
            onClick={() => product && onAdd(product)}
          >
            <ShoppingCart />
            {t('addToCart')}
          </Button>
        </div>
      }
    >
      {product && (
        <div className="flex flex-col gap-4" data-testid="scanned-product">
          <div className="flex items-center gap-3">
            <ProductThumb
              photoId={product.photoIds[0]}
              name={pickName(product)}
              colorKey={product.categoryId}
              className="size-16 text-2xl"
              zoomable
            />
            <div className="min-w-0 flex-1">
              <p className="font-display text-2xl leading-tight font-semibold tracking-[-0.01em] wrap-break-word text-text">
                {pickName(product)}
              </p>
              <p className="mt-0.5 truncate text-sm text-text-faint">
                <span className="nums">{product.barcode}</span>
                {category && ` · ${category}`}
              </p>
            </div>
          </div>

          {/* Цена — то, ради чего чаще всего и сканируют. */}
          <div className="hairline-gold flex items-baseline justify-between gap-3 rounded-2xl bg-brand-soft px-4 py-3">
            <span className="text-sm font-medium text-text-muted">{t('sellPrice')}</span>
            <Money value={product.price} size="xl" tone="brand" currency />
          </div>

          <dl className="grid grid-cols-2 gap-3">
            <Fact label={t('inStock')} wide={inCart === 0}>
              <span
                className={cn(
                  'font-semibold nums',
                  level === 'out' ? 'text-danger' : level === 'low' ? 'text-warning' : 'text-text',
                )}
              >
                {level === 'out' ? t('outOfStock') : `${product.stock} ${t('pieces')}`}
              </span>
            </Fact>
            {inCart > 0 && (
              <Fact label={t('alreadyInCart')}>
                <span className="font-semibold nums text-brand-text">
                  {inCart} {t('pieces')}
                </span>
              </Fact>
            )}
          </dl>
        </div>
      )}
    </Dialog>
  );
}
