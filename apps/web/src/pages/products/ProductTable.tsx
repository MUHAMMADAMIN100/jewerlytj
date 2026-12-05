import { Barcode, Package, Pencil, Trash2 } from 'lucide-react';
import type { MouseEvent } from 'react';
import type { ProductDto } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { Badge, Button, Money } from '@/shared/ui';
import { ProductThumb } from '@/entities/product/ProductThumb';
import { StockBadge } from '@/entities/product/StockBadge';

/** Что можно сделать с товаром из списка. */
export interface ProductActions {
  open: (product: ProductDto) => void;
  print: (product: ProductDto) => void;
  adjust: (product: ProductDto) => void;
  edit: (product: ProductDto) => void;
  /** Удаление — в архив, после подтверждения. */
  archive: (product: ProductDto) => void;
}

function categoryName(product: ProductDto): string | null {
  if (!product.categoryNameRu) return null;
  return pickName({
    nameRu: product.categoryNameRu,
    nameTj: product.categoryNameTj ?? product.categoryNameRu,
  });
}

function marginOf(product: ProductDto): number | null {
  return product.averageCost !== undefined && product.averageCost > 0
    ? Math.round(((product.price - product.averageCost) / product.averageCost) * 100)
    : null;
}

/**
 * Быстрые действия в конце строки: печать этикетки, остаток, правка.
 *
 * Нажатие не всплывает до строки: иначе поверх нужного окна открылась бы
 * ещё и карточка товара.
 */
function RowActions({
  product,
  isOwner,
  actions,
  className,
}: {
  product: ProductDto;
  isOwner: boolean;
  actions: ProductActions;
  className?: string;
}) {
  const { t } = useTranslation();
  const run = (action: (product: ProductDto) => void) => (event: MouseEvent) => {
    event.stopPropagation();
    action(product);
  };

  return (
    <div className={cn('flex shrink-0 items-center justify-end gap-3', className)}>
      <Button
        variant="ghost"
        size="icon"
        onClick={run(actions.print)}
        aria-label={t('print')}
        title={t('print')}
      >
        <Barcode />
      </Button>
      {isOwner && (
        <>
          <Button
            variant="ghost"
            size="icon"
            onClick={run(actions.adjust)}
            aria-label={t('inStock')}
            title={t('inStock')}
          >
            <Package />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={run(actions.edit)}
            aria-label={t('edit')}
            title={t('edit')}
          >
            <Pencil />
          </Button>
          {/* Из архива удалять нечего — там кнопка «Вернуть» в форме. */}
          {!product.archived && (
            <Button
              variant="ghost"
              size="icon"
              onClick={run(actions.archive)}
              aria-label={t('delete')}
              title={t('delete')}
              className="text-danger hover:bg-danger-soft hover:text-danger"
            >
              <Trash2 />
            </Button>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Таблица товаров на компьютере.
 *
 * Строка целиком кликабельна и открывает карточку товара. С клавиатуры
 * карточку открывает кнопка-название: у строки таблицы нет своего фокуса.
 * Фото — отдельная кнопка: открывает снимок целиком, а не карточку.
 * Колонки второго плана (категория, закупочная цена) появляются по мере
 * ширины экрана, а не сжимаются: таблица никогда не уезжает вбок. Каждое
 * значение выводится один раз — без скрытых копий для другой ширины.
 */
export function ProductTable({
  products,
  isOwner,
  actions,
}: {
  products: ProductDto[];
  isOwner: boolean;
  actions: ProductActions;
}) {
  const { t } = useTranslation();
  const head =
    'whitespace-nowrap px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-text-faint';

  return (
    <div className="overflow-hidden rounded-2xl border border-border-base/70 bg-surface shadow-card">
      <table className="w-full table-fixed border-collapse text-[15px]">
        <thead className="border-b border-border-base/70 bg-bg-subtle/60">
          <tr>
            {/* Название забирает всё свободное место, остальным колонкам —
                ширина по содержимому: так ничего не обрезается зря. */}
            <th className={head}>{t('product')}</th>
            <th className={cn(head, 'hidden w-40 2xl:table-cell')}>{t('category')}</th>
            <th className={cn(head, 'hidden w-40 xl:table-cell 2xl:w-56')}>{t('barcode')}</th>
            <th className={cn(head, 'w-[6.5rem] text-right')}>{t('price')}</th>
            {isOwner && (
              <th className={cn(head, 'hidden w-28 text-right xl:table-cell')}>{t('costShort')}</th>
            )}
            <th className={cn(head, 'w-36 text-right')}>{t('inStock')}</th>
            <th className={cn(head, isOwner ? 'w-[14.75rem]' : 'w-[4.5rem]')}>
              <span className="sr-only">{t('edit')}</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-base/70">
          {products.map((product) => {
            const margin = marginOf(product);
            return (
              <tr
                key={product.id}
                data-testid="product-card"
                data-product-id={product.id}
                onClick={() => actions.open(product)}
                className={cn(
                  'cursor-pointer transition-colors hover:bg-brand-soft/60',
                  product.archived && 'opacity-60',
                )}
              >
                <td className="px-4 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <ProductThumb
                      photoId={product.photoIds[0]}
                      name={pickName(product)}
                      colorKey={product.categoryId}
                      className="size-10 text-base"
                      zoomable
                    />
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          actions.open(product);
                        }}
                        data-testid="product-open"
                        className="block max-w-full cursor-pointer truncate text-left font-semibold tracking-tight text-text hover:text-brand-text"
                        // Полное название — подсказкой, когда оно не влезло.
                        title={pickName(product)}
                      >
                        {pickName(product)}
                      </button>
                      {product.archived && (
                        <p className="flex min-w-0 items-center gap-2 text-xs text-text-faint">
                          <Badge tone="neutral">{t('archived')}</Badge>
                        </p>
                      )}
                    </div>
                  </div>
                </td>
                <td
                  className="hidden truncate px-4 py-3 text-text-muted 2xl:table-cell"
                  title={categoryName(product) ?? undefined}
                >
                  {categoryName(product) ?? '—'}
                </td>
                <td className="hidden px-4 py-3 xl:table-cell">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 2xl:flex-nowrap">
                    <span className="nums text-sm text-text-muted">{product.barcode}</span>
                    {product.barcodeGenerated && (
                      <Badge tone="brand">{t('barcodeGenerated')}</Badge>
                    )}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <Money value={product.price} size="md" tone="brand" className="font-semibold" />
                </td>
                {isOwner && (
                  <td className="hidden px-4 py-3 text-right xl:table-cell">
                    {product.averageCost !== undefined && (
                      <>
                        <Money value={product.averageCost} size="sm" tone="muted" />
                        {margin !== null && (
                          <span className="block text-xs text-text-faint">{margin} %</span>
                        )}
                      </>
                    )}
                  </td>
                )}
                <td className="px-4 py-3 text-right">
                  <StockBadge product={product} />
                </td>
                <td className="px-3 py-2">
                  <RowActions product={product} isOwner={isOwner} actions={actions} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Строка товара на телефоне: без прокрутки вбок, две строки текста.
 *
 * Нажатие по строке открывает карточку, иконки справа — быстрые действия,
 * фото — снимок целиком.
 */
export function ProductListRow({
  product,
  isOwner,
  actions,
}: {
  product: ProductDto;
  isOwner: boolean;
  actions: ProductActions;
}) {
  const { t } = useTranslation();
  const category = categoryName(product);

  return (
    <li
      data-testid="product-card"
      data-product-id={product.id}
      // Карточку открывает нажатие в любом месте строки, а не только по
      // названию: нижняя часть с остатком раньше молчала.
      onClick={() => actions.open(product)}
      className={cn(
        'cursor-pointer rounded-2xl border border-border-base/70 bg-surface shadow-card',
        'transition-colors active:bg-brand-soft/60',
        product.archived && 'opacity-60',
      )}
    >
      {/* Фото и название — две кнопки рядом, а не одна в другой: фото
          открывает снимок, название с ценой — карточку. */}
      <div className="flex w-full items-center gap-3 px-4 pt-3">
        <ProductThumb
          photoId={product.photoIds[0]}
          name={pickName(product)}
          colorKey={product.categoryId}
          className="size-10 text-base"
          zoomable
        />
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            actions.open(product);
          }}
          data-testid="product-open"
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold tracking-tight text-text">
              {pickName(product)}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 text-xs text-text-faint">
              <span className="nums">{product.barcode}</span>
              {category && <span className="truncate">· {category}</span>}
            </span>
          </span>
          <Money value={product.price} size="md" tone="brand" className="shrink-0 font-semibold" />
        </button>
      </div>

      {/* Метки и кнопки в одну строку, а если метки не помещаются (красное
          «Нет в наличии» рядом с четырьмя кнопками на телефоне), кнопки
          уходят строкой ниже, к правому краю: раньше кнопка печати налезала
          на метку. Справа отступ 4 px — значок корзины стоит ровно под краем
          цены, и «1 шт.» с кнопками помещается в строку уже на 375 px. */}
      <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-1 pb-2 pl-[4.25rem] pr-1">
        <span className="flex flex-wrap items-center gap-2">
          <StockBadge product={product} />
          {product.barcodeGenerated && <Badge tone="brand">{t('barcodeGenerated')}</Badge>}
          {product.archived && <Badge tone="neutral">{t('archived')}</Badge>}
        </span>
        <RowActions product={product} isOwner={isOwner} actions={actions} className="ml-auto" />
      </div>
    </li>
  );
}
