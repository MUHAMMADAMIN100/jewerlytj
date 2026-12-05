import { useEffect, useState } from 'react';
import { PackageSearch, Plus, SlidersHorizontal } from 'lucide-react';
import type { ProductDto } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { useMediaQuery } from '@/shared/lib/use-media-query';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { PAGE_SIZE, useClientPage } from '@/shared/lib/use-page';
import { Button, EmptyState, Pagination, SearchField, Select, Skeleton, Switch } from '@/shared/ui';
import { useIsOwner } from '@/entities/auth/model';
import { useCategories, useCategoryStock, useProducts } from '@/entities/product/api';
import { LabelPrintDialog } from '@/features/labels/LabelPrintDialog';
import { ProductDetailsDialog } from './ProductDetailsDialog';
import { ProductListRow, ProductTable, type ProductActions } from './ProductTable';
import { StockAdjustDialog } from './StockAdjustDialog';
import { useProductEditor } from './use-product-editor';

export default function ProductsPage() {
  const { t } = useTranslation();
  const isOwner = useIsOwner();

  const [rawSearch, setRawSearch] = useState('');
  const [search, setSearch] = useState('');
  /** null — все категории, 'none' — товары без категории. */
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const editor = useProductEditor();
  const [labelProduct, setLabelProduct] = useState<ProductDto | null>(null);
  const [adjustProduct, setAdjustProduct] = useState<ProductDto | null>(null);
  const [detailsProduct, setDetailsProduct] = useState<ProductDto | null>(null);
  // Таблица — на планшете и компьютере; на телефоне вместо неё строки, чтобы
  // список не уезжал вбок.
  const wide = useMediaQuery('(min-width: 768px)');

  useEffect(() => {
    const timer = setTimeout(() => setSearch(rawSearch), 180);
    return () => clearTimeout(timer);
  }, [rawSearch]);

  const { data: categories } = useCategories();
  const { data: categoryStock } = useCategoryStock();
  const {
    data: products,
    isLoading,
    isPlaceholderData,
  } = useProducts({
    search,
    categoryId,
    includeArchived,
    lowStockOnly,
  });

  /**
   * Пока грузятся новые результаты поиска, на экране остаются прошлые — так
   * список не мигает пустотой на каждую букву. Но действия на карточке
   * (корректировка остатка, архивирование) необратимы, поэтому устаревшие
   * строки на это время не принимают нажатия.
   */
  const stale = rawSearch !== search || isPlaceholderData;

  const visible = products ?? [];
  // Каталог приходит целиком, а на экране — по 10 товаров. Новый поиск или
  // фильтр открывает первую страницу.
  const { page, setPage, pageItems, total } = useClientPage(
    visible,
    `${search}|${categoryId ?? ''}|${includeArchived}|${lowStockOnly}`,
  );

  // Рядом с категорией — сколько в ней товаров и сколько их штук осталось:
  // «Парфюм · 41 · 68 шт.». У «Все категории» — по всему магазину.
  const stockOf = new Map(categoryStock?.map((entry) => [entry.categoryId ?? 'none', entry]));
  const inStore = categoryStock?.reduce(
    (sum, entry) => ({
      productCount: sum.productCount + entry.productCount,
      stockTotal: sum.stockTotal + entry.stockTotal,
    }),
    { productCount: 0, stockTotal: 0 },
  );
  const stockHint = (entry: { productCount: number; stockTotal: number } | undefined) =>
    entry && `${entry.productCount} · ${entry.stockTotal} ${t('pieces')}`;

  const actions: ProductActions = {
    open: (product) => setDetailsProduct(product),
    print: (product) => setLabelProduct(product),
    adjust: (product) => setAdjustProduct(product),
    edit: editor.edit,
    archive: editor.archive,
  };

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-inset z-10 bg-surface border-b border-border-base px-4 pt-4 pb-3 lg:px-6 lg:pt-6">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h1 className="title-display text-[2rem] text-text lg:text-[2.5rem]">
            {t('products')}
          </h1>

          {isOwner && (
            <Button
              variant="primary"
              size="md"
              // Подпись прячется на узком экране, поэтому доступное имя
              // задаётся явно: без него кнопка остаётся безымянной иконкой.
              aria-label={t('newProduct')}
              onClick={editor.openNew}
            >
              <Plus />
              <span className="hidden sm:inline">{t('newProduct')}</span>
            </Button>
          )}
        </div>

        {/* Категория — всегда на виду, в строке поиска. На телефоне список
            уходит отдельной строкой под поиск: втроём им там тесно. Поле
            широкое: рядом с названием — число товаров и штук, и «Ҳамаи
            категорияҳо · 139 · 165 дона» должно влезть целиком. */}
        <div className="flex flex-wrap gap-3 md:flex-nowrap">
          <SearchField value={rawSearch} onValueChange={setRawSearch} className="min-w-0 flex-1" />

          <div className="order-last w-full md:order-none md:w-80 md:shrink-0 lg:w-96">
            <Select
              ariaLabel={t('category')}
              value={categoryId ?? 'all'}
              onValueChange={(value) => setCategoryId(value === 'all' ? null : value)}
              className={cn(categoryId !== null && 'border-brand/60 text-brand-text')}
              options={[
                { value: 'all', label: t('allCategories'), hint: stockHint(inStore) },
                ...(categories ?? []).map((category) => ({
                  value: category.id,
                  label: pickName(category),
                  // Пока сводка не пришла — хотя бы число товаров, как раньше.
                  hint:
                    stockHint(stockOf.get(category.id)) ??
                    (category.productCount === undefined
                      ? undefined
                      : String(category.productCount)),
                })),
                { value: 'none', label: t('noCategory'), hint: stockHint(stockOf.get('none')) },
              ]}
            />
          </div>

          <Button
            variant={filtersOpen || lowStockOnly || includeArchived ? 'primary' : 'secondary'}
            size="icon"
            onClick={() => setFiltersOpen((current) => !current)}
            aria-label={t('filters')}
            aria-expanded={filtersOpen}
            className="h-12 w-12"
          >
            <SlidersHorizontal />
          </Button>
        </div>

        {filtersOpen && (
          // Шапка закреплена, поэтому панель не может быть выше экрана: при
          // десятках категорий переключатели уходили под нижнее меню и до
          // «Показать архив» было не дотянуться. Лишнее прокручивается внутри.
          <div className="mt-3 flex max-h-[55dvh] flex-col gap-3 overflow-y-auto overscroll-contain rounded-2xl bg-bg-subtle p-3 animate-in-fade">
            <Switch
              checked={lowStockOnly}
              onCheckedChange={setLowStockOnly}
              label={t('lowStockOnly')}
            />

            {isOwner && (
              <Switch
                checked={includeArchived}
                onCheckedChange={setIncludeArchived}
                label={t('showArchived')}
              />
            )}
          </div>
        )}
      </header>

      <div
        aria-busy={stale}
        className={cn(
          'flex-1 p-4 pb-24 lg:p-6 transition-opacity duration-150',
          stale && 'pointer-events-none opacity-40',
        )}
      >
        {isLoading ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 9 }, (_, index) => (
              <Skeleton key={index} className="h-16 w-full rounded-2xl" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState icon={<PackageSearch />} title={t('nothingFound')} />
        ) : (
          <div className="flex flex-col gap-4">
            {wide ? (
              <ProductTable products={pageItems} isOwner={isOwner} actions={actions} />
            ) : (
              <ul className="stagger flex flex-col gap-3">
                {pageItems.map((product) => (
                  <ProductListRow
                    key={product.id}
                    product={product}
                    isOwner={isOwner}
                    actions={actions}
                  />
                ))}
              </ul>
            )}
            <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
          </div>
        )}
      </div>

      {/* Карточка берётся из свежего списка: после корректировки остатка или
          правки она сразу показывает новые данные. */}
      <ProductDetailsDialog
        product={
          detailsProduct
            ? (visible.find((product) => product.id === detailsProduct.id) ?? detailsProduct)
            : null
        }
        open={detailsProduct !== null}
        onOpenChange={(open) => !open && setDetailsProduct(null)}
        isOwner={isOwner}
        onPrint={(product) => {
          setDetailsProduct(null);
          actions.print(product);
        }}
        onAdjust={(product) => {
          setDetailsProduct(null);
          actions.adjust(product);
        }}
        onEdit={(product) => {
          setDetailsProduct(null);
          actions.edit(product);
        }}
      />

      {editor.dialogs}

      <LabelPrintDialog
        product={labelProduct}
        open={labelProduct !== null}
        onOpenChange={(open) => !open && setLabelProduct(null)}
      />

      <StockAdjustDialog
        product={adjustProduct}
        open={adjustProduct !== null}
        onOpenChange={(open) => !open && setAdjustProduct(null)}
      />
    </div>
  );
}
