import { useVirtualizer } from '@tanstack/react-virtual';
import { MoreVertical, PackageSearch, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ProductDto } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { Button, EmptyState, Money, SearchField, Skeleton } from '@/shared/ui';
// Меню подключается напрямую, не через общий индекс: иначе оно попадало бы
// в стартовый чанк, а нужно только на кассе владельца.
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/shared/ui/menu';
import { ProductThumb } from '@/entities/product/ProductThumb';
import { StockBadge } from '@/entities/product/StockBadge';
import { useCategories, useProducts } from '@/entities/product/api';

/**
 * Выбор товара руками.
 *
 * Список виртуализирован: в каталоге на тысячи позиций браузер рисует только
 * видимые строки, иначе прокрутка на телефоне начинает заедать уже на паре
 * сотен товаров.
 */
/** Правка и удаление товара прямо с кассы — только владельцу. */
export interface ProductRowActions {
  edit: (product: ProductDto) => void;
  archive: (product: ProductDto) => void;
}

export function ProductPicker({
  onPick,
  actions,
  searchAddon,
  className,
}: {
  onPick: (product: ProductDto) => void;
  actions?: ProductRowActions;
  /** Справа от поиска — на кассе телефона там вход в смену. */
  searchAddon?: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  const [rawSearch, setRawSearch] = useState('');
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);

  // Запрос уходит не на каждую букву: кассир печатает быстро, и без задержки
  // на «наушники» ушло бы восемь запросов вместо одного.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(rawSearch), 180);
    return () => clearTimeout(timer);
  }, [rawSearch]);

  const { data: categories } = useCategories();
  const { data: products, isLoading, isPlaceholderData } = useProducts({ search, categoryId });

  const list = useMemo(() => products ?? [], [products]);

  /**
   * Список показывает прошлые результаты, пока грузятся новые.
   *
   * Это сделано намеренно — иначе каталог мигает пустотой на каждую букву. Но
   * тогда на экране на долю секунды висят строки, не отвечающие набранному
   * запросу, и быстрый кассир может ткнуть не в тот товар. Пока идёт
   * обновление, список приглушается и не принимает нажатия: задержка мала, а
   * ошибка стоила бы неверной позиции в чеке.
   *
   * Приглушение держится и пока набранный текст ждёт задержки, и пока ответ
   * на него ещё не пришёл: на экране в это время прошлый список.
   */
  const stale = rawSearch !== search || isPlaceholderData;

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: list.length,
    getScrollElement: () => scrollRef.current,
    // Карточка 64 px и 12 px воздуха до следующей.
    estimateSize: () => 76,
    overscan: 8,
  });

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div className="flex flex-col gap-3 border-b border-border-base bg-surface/80 p-4 lg:border-none lg:bg-transparent lg:px-6 lg:pt-6 lg:pb-2">
        <div className="flex items-center gap-3">
          <SearchField value={rawSearch} onValueChange={setRawSearch} className="min-w-0 flex-1" />
          {searchAddon}
        </div>

        {categories && categories.length > 0 && (
          <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-0.5">
            <CategoryChip
              label={t('all')}
              active={categoryId === null}
              onClick={() => setCategoryId(null)}
            />
            {categories.map((category) => (
              <CategoryChip
                key={category.id}
                label={pickName(category)}
                active={categoryId === category.id}
                onClick={() => setCategoryId(category.id)}
              />
            ))}
          </div>
        )}
      </div>

      <div
        ref={scrollRef}
        aria-busy={stale}
        className={cn(
          'min-h-0 flex-1 overflow-y-auto transition-opacity duration-150',
          stale && 'pointer-events-none opacity-40',
        )}
      >
        {isLoading ? (
          <div className="flex flex-col gap-3 p-4 lg:px-6">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="h-16 w-full rounded-2xl" />
            ))}
          </div>
        ) : list.length === 0 ? (
          <EmptyState
            icon={<PackageSearch />}
            title={t('nothingFound')}
            hint={search ? undefined : t('cartEmptyHint')}
          />
        ) : (
          <div
            // Строки стоят абсолютно, и padding их не сдвигает: отступ 16 px
            // сверху задаётся смещением, а снизу — запасом высоты.
            style={{ height: virtualizer.getTotalSize() + 16 + 4, position: 'relative' }}
          >
            {virtualizer.getVirtualItems().map((row) => {
              const product = list[row.index]!;
              return (
                <div
                  key={product.id}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    height: row.size - 12,
                    transform: `translateY(${row.start + 16}px)`,
                  }}
                  className="px-4 lg:px-6"
                >
                  <ProductRow product={product} onPick={onPick} actions={actions} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function CategoryChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'h-9 shrink-0 cursor-pointer rounded-full border px-4 text-sm font-semibold',
        'transition-[background-color,border-color,color,box-shadow] duration-200 active:scale-[0.97]',
        active
          ? 'border-brand-2/50 bg-brand-gradient text-on-brand shadow-glow-brand'
          : 'border-border-base bg-surface text-text-muted hover:border-border-strong hover:text-text',
      )}
    >
      {label}
    </button>
  );
}

function ProductRow({
  product,
  onPick,
  actions,
}: {
  product: ProductDto;
  onPick: (product: ProductDto) => void;
  actions?: ProductRowActions;
}) {
  const { t } = useTranslation();
  const outOfStock = product.stock <= 0;

  // Вся строка — кнопка «в корзину»; кнопка «⋯» стоит рядом, а не внутри:
  // кнопка в кнопке недопустима, и нажатие на меню не клало бы товар в корзину.
  return (
    <div
      className={cn(
        'flex h-16 w-full items-center rounded-2xl',
        'border border-border-base bg-surface shadow-card',
        'transition-[border-color,box-shadow,translate] duration-200 hover:-translate-y-px hover:border-brand-2/45 hover:shadow-raised',
        outOfStock && 'opacity-70',
        actions && 'pr-1.5',
      )}
    >
      <button
        type="button"
        onClick={() => onPick(product)}
        className={cn(
          'flex h-full min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-2xl px-3 text-left',
          'transition-transform duration-150 active:scale-[0.99]',
        )}
      >
        <ProductThumb
          photoId={product.photoIds[0]}
          name={pickName(product)}
          colorKey={product.categoryId}
        />

        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold tracking-tight text-text">
            {pickName(product)}
          </p>
          {/* Остаток первым, как в «Товарах»: штрихкод занимает только то, что
              осталось (flex-1 от нуля). На узком телефоне у дорогого товара
              строка раньше уезжала под цену. Если на штрихкод нет и 48 px, он
              переносится на вторую строку, а её не видно: огрызок «2…» рядом
              с меткой только путал. Высота — ровно метка (22 px), иначе
              у неё срезалась бы рамка. */}
          <div className="flex h-5.5 flex-wrap content-start items-center gap-x-2 overflow-hidden text-xs text-text-faint">
            <StockBadge product={product} shrinkable className="text-xs" />
            <span className="nums min-w-12 flex-1 truncate">{product.barcode}</span>
          </div>
        </div>

        {/* Цена — антиквой, как надпись на ценнике. */}
        <Money value={product.price} size="lg" className="money-display text-[1.375rem] font-medium" />
      </button>
      {actions && (
        <Menu>
          <MenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('productActions')}
              title={t('productActions')}
              data-testid="product-row-menu"
            >
              <MoreVertical />
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={() => actions.edit(product)}>
              <Pencil />
              {t('edit')}
            </MenuItem>
            <MenuItem tone="danger" onSelect={() => actions.archive(product)}>
              <Trash2 />
              {t('delete')}
            </MenuItem>
          </MenuContent>
        </Menu>
      )}
    </div>
  );
}
