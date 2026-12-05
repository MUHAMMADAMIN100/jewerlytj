import { Minus, Plus, ShoppingCart, Tag, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { Button, EmptyState, Money } from '@/shared/ui';
import { ProductThumb } from '@/entities/product/ProductThumb';
import { useCartCount, useCartStore, useCartTotals, type CartItem } from './model';
import { DiscountDialog } from './DiscountDialog';

/**
 * Корзина.
 *
 * Все действия здесь мгновенные: количество, скидка и удаление меняют только
 * состояние в браузере. Сервер узнаёт о продаже один раз — при оплате.
 */
export function CartPanel({
  onPay,
  disabled,
  className,
}: {
  onPay: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const items = useCartStore((state) => state.items);
  const clear = useCartStore((state) => state.clear);
  const setOrderDiscount = useCartStore((state) => state.setOrderDiscount);
  const setOrderDiscountPercent = useCartStore((state) => state.setOrderDiscountPercent);
  const orderDiscountPercent = useCartStore((state) => state.orderDiscountPercent);
  const totals = useCartTotals();
  // Считаются единицы товара, а не строки: подпись «шт.» рядом с числом строк
  // читается как количество товара и вводит кассира в заблуждение.
  const unitCount = useCartCount();

  const [discountTarget, setDiscountTarget] = useState<CartItem | 'order' | null>(null);

  const subtotalAfterItems = totals.subtotal - totals.itemDiscountTotal;

  return (
    <div className={cn('flex min-h-0 flex-col bg-surface', className)}>
      <div className="flex items-center justify-between gap-2 border-b border-border-base px-4 py-3">
        <h2 className="text-base font-bold text-text">
          {t('cart')}
          {items.length > 0 && (
            <span className="ml-2 text-sm font-medium text-text-faint">
              {unitCount} {t('pieces')}
            </span>
          )}
        </h2>

        {items.length > 0 && (
          <Button variant="ghost" size="sm" onClick={clear}>
            <Trash2 />
            {t('clearCart')}
          </Button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto bg-bg">
        {items.length === 0 ? (
          <EmptyState icon={<ShoppingCart />} title={t('cartEmpty')} hint={t('cartEmptyHint')} />
        ) : (
          <ul className="flex flex-col gap-3 p-4">
            {items.map((item) => (
              <CartRow
                key={item.productId}
                item={item}
                onDiscount={() => setDiscountTarget(item)}
              />
            ))}
          </ul>
        )}
      </div>

      {items.length > 0 && (
        <div className="flex flex-col gap-3 border-t border-border-base/70 bg-surface p-4 pb-safe">
          {/* Итог — отдельным блоком: это число кассир называет покупателю. */}
          <div className="flex flex-col gap-3 rounded-2xl bg-bg-subtle p-4">
            <div className="flex items-center justify-between text-sm text-text-muted">
              <span>{t('subtotal')}</span>
              <Money value={totals.subtotal} tone="muted" />
            </div>

            {totals.discountTotal > 0 && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-text-muted">{t('discount')}</span>
                <Money value={-totals.discountTotal} tone="danger" />
              </div>
            )}

            <button
              type="button"
              onClick={() => setDiscountTarget('order')}
              className={cn(
                'flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl',
                'border border-dashed border-border-strong text-sm font-semibold text-text-muted',
                'transition-colors hover:border-brand hover:bg-surface hover:text-brand-text',
              )}
            >
              <Tag className="size-4" />
              {t('discountOnOrder')}
            </button>

            <div className="flex items-baseline justify-between gap-3 border-t border-border-base pt-3">
              <span className="text-base font-semibold text-text-muted">{t('total')}</span>
              <Money value={totals.total} size="xl" currency />
            </div>
          </div>

          <Button variant="pay" size="xl" block onClick={onPay} disabled={disabled}>
            {t('pay')}
          </Button>
        </div>
      )}

      <DiscountDialog
        open={discountTarget !== null}
        onOpenChange={(open) => !open && setDiscountTarget(null)}
        title={discountTarget === 'order' ? t('discountOnOrder') : t('discountOnItem')}
        baseAmount={
          discountTarget === 'order'
            ? subtotalAfterItems
            : discountTarget
              ? discountTarget.unitPrice * discountTarget.quantity
              : 0
        }
        currentDiscount={
          discountTarget === 'order' ? totals.orderDiscount : (discountTarget?.discount ?? 0)
        }
        currentPercent={
          discountTarget === 'order'
            ? orderDiscountPercent
            : (discountTarget?.discountPercent ?? null)
        }
        onApply={(amount, percentBasisPoints) => {
          if (discountTarget === 'order') {
            if (percentBasisPoints !== null) setOrderDiscountPercent(percentBasisPoints);
            else setOrderDiscount(amount);
          } else if (discountTarget) {
            const { setItemDiscount, setItemDiscountPercent } = useCartStore.getState();
            if (percentBasisPoints !== null)
              setItemDiscountPercent(discountTarget.productId, percentBasisPoints);
            else setItemDiscount(discountTarget.productId, amount);
          }
          setDiscountTarget(null);
        }}
      />
    </div>
  );
}

function CartRow({ item, onDiscount }: { item: CartItem; onDiscount: () => void }) {
  const { t } = useTranslation();
  const increment = useCartStore((state) => state.increment);
  const remove = useCartStore((state) => state.remove);

  const lineTotal = item.unitPrice * item.quantity - item.discount;
  // Подсветка на секунду после сканирования: кассир смотрит на покупателя и
  // замечает изменение боковым зрением.
  const justTouched = Date.now() - item.touchedAt < 800;

  return (
    <li
      data-testid="cart-item"
      className={cn(
        'rounded-2xl border border-border-base/60 bg-surface p-3 shadow-card',
        justTouched && 'animate-flash',
      )}
    >
      <div className="mb-3 flex items-start gap-3">
        <ProductThumb
          photoId={item.photoId}
          name={pickName(item)}
          colorKey={item.categoryId}
          className="size-10 rounded-xl text-base"
        />

        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-snug tracking-tight text-text">
            {pickName(item)}
          </p>
          <p className="text-xs text-text-faint">
            <Money value={item.unitPrice} size="sm" tone="muted" /> × {item.quantity}
            {item.discount > 0 && (
              <>
                {' · '}
                <span className="font-semibold text-danger">
                  −<Money value={item.discount} size="sm" tone="danger" />
                </span>
              </>
            )}
          </p>
        </div>

        <Money value={lineTotal} size="lg" />
      </div>

      <div className="flex items-center gap-3">
        {/* Количество — «таблеткой»: минус приглушён, плюс выделен цветом,
            потому что добавляют чаще, чем убирают. */}
        <div className="flex items-center gap-1 rounded-full bg-bg-subtle p-1">
          <button
            type="button"
            onClick={() => increment(item.productId, -1)}
            aria-label={`${t('quantity')} −1`}
            className="flex size-10 cursor-pointer items-center justify-center rounded-full text-text-muted transition-all hover:bg-surface hover:text-text active:scale-90"
          >
            <Minus className="size-4" />
          </button>

          <span className="min-w-9 text-center text-lg font-bold nums text-text">
            {item.quantity}
          </span>

          <button
            type="button"
            onClick={() => increment(item.productId, 1)}
            aria-label={`${t('quantity')} +1`}
            className="flex size-10 cursor-pointer items-center justify-center rounded-full bg-brand-soft text-brand-text shadow-card transition-all hover:shadow-raised active:scale-90"
          >
            <Plus className="size-4" />
          </button>
        </div>

        <Button variant="ghost" size="sm" onClick={onDiscount}>
          <Tag />
          {t('discount')}
        </Button>

        <Button
          variant="ghost"
          size="icon"
          onClick={() => remove(item.productId)}
          aria-label={t('delete')}
          className="ml-auto rounded-full text-danger hover:bg-danger-soft"
        >
          <Trash2 />
        </Button>
      </div>

      {item.quantity > item.stock && (
        <p className="mt-2 text-xs font-semibold text-warning">
          {t('inStock')}: {item.stock}
        </p>
      )}
    </li>
  );
}
