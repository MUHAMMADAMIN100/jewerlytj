import { Barcode, Package, Pencil } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ProductDto } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { Badge, Button, Dialog, Money } from '@/shared/ui';
import { ProductThumb } from '@/entities/product/ProductThumb';
import { useProduct, useProductMovements } from '@/entities/product/api';
import { stockLevel } from '@/entities/product/stock-level';
import { ProductPhotos } from '@/features/product-photos/ProductPhotos';

/**
 * Подробная карточка товара — по клику на строку таблицы.
 *
 * Таблица показывает главное, чтобы список читался с одного взгляда; всё
 * остальное собрано здесь. Владелец видит ещё закупочную цену, наценку и
 * последние движения склада — кассиру их сервер не отдаёт.
 */
export function ProductDetailsDialog({
  product,
  open,
  onOpenChange,
  isOwner,
  onPrint,
  onAdjust,
  onEdit,
}: {
  product: ProductDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isOwner: boolean;
  onPrint: (product: ProductDto) => void;
  onAdjust: (product: ProductDto) => void;
  onEdit: (product: ProductDto) => void;
}) {
  const { t } = useTranslation();
  // Движения склада — только владельцу: у кассира сервер ответил бы отказом.
  const { data: movements } = useProductMovements(open && isOwner ? (product?.id ?? null) : null);
  // Свежая карточка: после добавления фото обложка меняется сразу.
  const { data: fresh } = useProduct(open ? (product?.id ?? null) : null);

  if (!product) return null;

  const level = stockLevel(product);
  const margin =
    product.averageCost !== undefined && product.averageCost > 0
      ? Math.round(((product.price - product.averageCost) / product.averageCost) * 100)
      : null;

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
      title={t('product')}
      size="md"
      centered
      footer={
        // Кнопки в один ряд и на телефоне: столбиком они занимали половину
        // экрана, и на сами сведения места не оставалось.
        // На узком телефоне иконки прячутся: подписи трёх кнопок в ряд иначе не
        // помещаются.
        <div
          className={cn(
            'grid gap-3 max-sm:[&_svg]:hidden',
            isOwner ? 'grid-cols-3' : 'grid-cols-1',
          )}
        >
          <Button
            variant="secondary"
            size="md"
            block
            className="px-2"
            onClick={() => onPrint(product)}
          >
            <Barcode />
            {t('print')}
          </Button>
          {isOwner && (
            <>
              <Button
                variant="gold"
                size="md"
                block
                className="px-2"
                onClick={() => onAdjust(product)}
              >
                <Package />
                {t('inStock')}
              </Button>
              <Button
                variant="primary"
                size="md"
                block
                className="px-2"
                onClick={() => onEdit(product)}
              >
                <Pencil />
                {t('edit')}
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4" data-testid="product-details">
        <div className="flex items-center gap-3">
          <ProductThumb
            photoId={(fresh ?? product).photoIds[0]}
            name={pickName(product)}
            colorKey={product.categoryId}
            className="size-14 text-xl"
            zoomable
          />
          <div className="min-w-0 flex-1">
            <p className="font-display text-2xl leading-tight font-semibold tracking-[-0.01em] text-text">
              {pickName(product)}
            </p>
            {product.archived && (
              <Badge tone="neutral" className="mt-1">
                {t('archived')}
              </Badge>
            )}
          </div>
        </div>

        {/* Цена — главное число карточки. */}
        <div className="hairline-gold flex items-baseline justify-between rounded-2xl bg-brand-soft px-4 py-3">
          <span className="text-sm font-medium text-text-muted">{t('sellPrice')}</span>
          <Money value={product.price} size="xl" tone="brand" currency />
        </div>

        <dl className="grid grid-cols-2 gap-3">
          <Fact label={t('barcode')} wide>
            <span className="nums">{product.barcode}</span>
            {product.barcodeGenerated && (
              <Badge tone="brand" className="ml-2">
                {t('barcodeGenerated')}
              </Badge>
            )}
          </Fact>
          <Fact label={t('category')}>
            {product.categoryNameRu
              ? pickName({
                  nameRu: product.categoryNameRu,
                  nameTj: product.categoryNameTj ?? product.categoryNameRu,
                })
              : t('noCategory')}
          </Fact>
          <Fact label={t('inStock')}>
            <span
              className={cn(
                'font-semibold nums',
                level === 'out' ? 'text-danger' : level === 'low' ? 'text-warning' : 'text-text',
              )}
            >
              {product.stock} {t('pieces')}
            </span>
          </Fact>
          <Fact label={t('minStock')}>
            <span className="nums">
              {product.minStock > 0 ? `${product.minStock} ${t('pieces')}` : '—'}
            </span>
          </Fact>
          {isOwner && product.averageCost !== undefined && (
            <>
              <Fact label={t('costPrice')}>
                <Money value={product.averageCost} size="md" />
              </Fact>
              <Fact label={t('margin')}>
                <span className="nums">{margin !== null ? `${margin} %` : '—'}</span>
              </Fact>
            </>
          )}
        </dl>

        <ProductPhotos productId={product.id} initialPhotoIds={product.photoIds} />

        {isOwner && movements && movements.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-semibold text-text-muted">{t('stockHistory')}</p>
            <ul className="divide-y divide-border-base rounded-2xl border border-border-base/70">
              {movements.slice(0, 6).map((movement) => (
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

/** Подпись и значение на серой плашке — как в карточке товара. */
export function Fact({
  label,
  children,
  wide,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={cn('rounded-2xl bg-bg-subtle px-4 py-3', wide && 'col-span-2')}>
      <dt className="text-xs font-medium text-text-faint">{label}</dt>
      <dd className="mt-0.5 flex min-w-0 flex-wrap items-center text-[15px] text-text">
        {children}
      </dd>
    </div>
  );
}
