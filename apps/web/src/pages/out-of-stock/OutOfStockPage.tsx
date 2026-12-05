import { useEffect, useMemo, useState } from 'react';
import { PackageCheck, PackagePlus, PackageSearch } from 'lucide-react';
import { buildProductSearchText, normalizeForSearch, type ProductDto } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { PAGE_SIZE, useClientPage } from '@/shared/lib/use-page';
import {
  Button,
  Card,
  EmptyState,
  Money,
  Pagination,
  SearchField,
  Select,
  Skeleton,
} from '@/shared/ui';
import { ProductThumb } from '@/entities/product/ProductThumb';
import { useOutOfStockProducts } from '@/entities/product/api';
import { ReceiveStockDialog } from './ReceiveStockDialog';

/** «Без категории» в выборе категории. */
const NONE = 'none';
/** «Все категории». */
const ALL = 'all';

const categoryName = (product: ProductDto) =>
  product.categoryNameRu
    ? pickName({
        nameRu: product.categoryNameRu,
        nameTj: product.categoryNameTj ?? product.categoryNameRu,
      })
    : null;

/**
 * «Нет в наличии» — товары с остатком ноль или меньше, без архива.
 *
 * Отсюда товар сразу приходуют: кнопка у строки открывает приход на этот
 * товар. Пришедший товар уходит из списка сам — остаток в нём правится по
 * событию склада, — а закончившийся на любой кассе появляется без
 * перезагрузки.
 *
 * Список небольшой и приходит целиком, поэтому поиск и категория считаются
 * на месте: у каждой категории видно, сколько в ней таких товаров.
 */
export default function OutOfStockPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>(ALL);
  const [receiving, setReceiving] = useState<ProductDto | null>(null);

  const { data, isLoading } = useOutOfStockProducts();
  // Остаток пришедшего товара уже поправлен по событию склада, а свежий
  // список ещё не пришёл: такой товар не показываем.
  const products = useMemo(
    () => (data ?? []).filter((product) => product.stock <= 0 && !product.archived),
    [data],
  );

  const categories = useMemo(() => {
    const byId = new Map<string, { name: string; count: number }>();
    let loose = 0;
    for (const product of products) {
      const name = categoryName(product);
      if (!product.categoryId || !name) {
        loose += 1;
        continue;
      }
      const entry = byId.get(product.categoryId) ?? { name, count: 0 };
      entry.count += 1;
      byId.set(product.categoryId, entry);
    }
    const list = [...byId.entries()]
      .map(([id, entry]) => ({ id, ...entry }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    return { list, loose };
  }, [products]);

  // Последний товар выбранной категории оприходовали — она пропадает из
  // списка, и показываются все.
  useEffect(() => {
    if (category === ALL) return;
    const present =
      category === NONE
        ? categories.loose > 0
        : categories.list.some((entry) => entry.id === category);
    if (!present) setCategory(ALL);
  }, [categories, category]);

  const query = normalizeForSearch(search);
  const visible = products.filter(
    (product) =>
      (category === ALL ||
        (category === NONE ? !product.categoryId : product.categoryId === category)) &&
      (!query || buildProductSearchText(product).includes(query)),
  );
  const { page, setPage, pageItems, total } = useClientPage(visible, `${query}|${category}`);

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-inset z-10 bg-surface border-b border-border-base px-4 pt-4 pb-3 lg:px-6 lg:pt-6">
        <h1 className="mb-3 title-display text-[2rem] text-text lg:text-[2.5rem]">
          {t('navOutOfStock')}
        </h1>

        {/* Категория на телефоне — отдельной строкой под поиском, как в
            «Товарах»: вдвоём им там тесно. */}
        <div className="flex flex-wrap gap-3 md:flex-nowrap">
          <SearchField value={search} onValueChange={setSearch} className="min-w-0 flex-1" />
          <div className="w-full md:w-80 md:shrink-0">
            <Select
              ariaLabel={t('category')}
              value={category}
              onValueChange={setCategory}
              className={cn(category !== ALL && 'border-brand/60 text-brand-text')}
              options={[
                { value: ALL, label: t('allCategories'), hint: String(products.length) },
                ...categories.list.map((entry) => ({
                  value: entry.id,
                  label: entry.name,
                  hint: String(entry.count),
                })),
                ...(categories.loose > 0
                  ? [{ value: NONE, label: t('noCategory'), hint: String(categories.loose) }]
                  : []),
              ]}
            />
          </div>
        </div>
      </header>

      <div className="flex-1 p-4 pb-24 lg:p-6">
        {isLoading ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-20 w-full rounded-2xl" />
            ))}
          </div>
        ) : products.length === 0 ? (
          <EmptyState icon={<PackageCheck />} title={t('allInStock')} hint={t('allInStockHint')} />
        ) : visible.length === 0 ? (
          <EmptyState icon={<PackageSearch />} title={t('nothingFound')} />
        ) : (
          <div className="flex flex-col gap-4">
            <ul className="stagger flex flex-col gap-3">
              {pageItems.map((product) => (
                <OutOfStockRow key={product.id} product={product} onReceive={setReceiving} />
              ))}
            </ul>
            <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
          </div>
        )}
      </div>

      <ReceiveStockDialog product={receiving} onClose={() => setReceiving(null)} />
    </div>
  );
}

function OutOfStockRow({
  product,
  onReceive,
}: {
  product: ProductDto;
  onReceive: (product: ProductDto) => void;
}) {
  const { t } = useTranslation();
  const name = pickName(product);
  const category = categoryName(product);

  return (
    <li>
      {/* На телефоне кнопка — во всю ширину под товаром: рядом с ней
          название сжималось бы до пары букв. */}
      <Card className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <ProductThumb
            photoId={product.photoIds[0]}
            name={name}
            colorKey={product.categoryId}
            className="size-12 text-lg"
            zoomable
          />
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-[15px] font-semibold leading-snug text-text">{name}</p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-text-faint">
              {/* Продали больше, чем числилось, — видно, сколько не хватает. */}
              {product.stock < 0 && (
                <span className="font-semibold text-danger nums">
                  {`−${-product.stock}`} {t('pieces')}
                </span>
              )}
              <span className="nums">{product.barcode}</span>
              {category && <span>{category}</span>}
            </p>
          </div>
          <Money value={product.price} size="lg" tone="brand" className="shrink-0" />
        </div>

        <Button
          variant="gold"
          size="md"
          className="w-full sm:w-auto sm:shrink-0"
          aria-label={`${t('receiveStock')}: ${name}`}
          onClick={() => onReceive(product)}
        >
          <PackagePlus />
          {t('receiveStock')}
        </Button>
      </Card>
    </li>
  );
}
