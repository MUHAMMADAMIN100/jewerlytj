import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2, Truck } from 'lucide-react';
import { formatMoney, parseMoney, type ProductDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { PAGE_SIZE } from '@/shared/lib/use-page';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  Input,
  Money,
  Pagination,
  SearchField,
  Skeleton,
  toast,
} from '@/shared/ui';
import { useIsOwner } from '@/entities/auth/model';
import { useProducts } from '@/entities/product/api';
import { useCreatePurchase, usePurchasesPage } from '@/entities/sale/api';
import { ProductFormDialog } from '@/pages/products/ProductFormDialog';

interface DraftLine {
  product: ProductDto;
  quantity: number;
  /** Закупочная цена строкой: кассир вводит её вручную с накладной. */
  unitCostText: string;
}

/**
 * Приход товара. Вносят владелец и кассир, список с ценами видят оба.
 *
 * Закупочную цену кассир вводит с накладной: прежней цены ему не
 * подставляется, и без цены приход у него не проводится — ноль занизил бы
 * себестоимость. Пришедшую модель, которой ещё нет в базе, заводят прямо
 * отсюда, кнопкой «Новый товар» в выборе позиции.
 */
export default function PurchasesPage() {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  // Накладные по 10: старые не теряются за последними пятьюдесятью.
  const [page, setPage] = useState(1);
  const { data, isLoading, isPlaceholderData } = usePurchasesPage(page);
  const purchases = data?.items;
  const createPurchase = useCreatePurchase();

  const [formOpen, setFormOpen] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [newProductOpen, setNewProductOpen] = useState(false);
  /** Строки, где кассир не указал закупочную цену. */
  const [missingCost, setMissingCost] = useState<ReadonlySet<string>>(new Set());

  const total = useMemo(
    () =>
      lines.reduce((sum, line) => sum + line.quantity * (parseMoney(line.unitCostText) ?? 0), 0),
    [lines],
  );

  function resetForm() {
    setLines([]);
    setMissingCost(new Set());
  }

  function setLineCost(productId: string, unitCostText: string) {
    setLines((current) =>
      current.map((entry) => (entry.product.id === productId ? { ...entry, unitCostText } : entry)),
    );
    setMissingCost((current) => {
      if (!current.has(productId)) return current;
      const next = new Set(current);
      next.delete(productId);
      return next;
    });
  }

  function addProduct(product: ProductDto) {
    setLines((current) => {
      if (current.some((line) => line.product.id === product.id)) return current;
      return [
        ...current,
        {
          product,
          quantity: 1,
          // Прошлая закупочная цена подставляется как подсказка: чаще всего
          // поставка приходит по той же цене, и править нечего.
          unitCostText:
            product.averageCost !== undefined && product.averageCost > 0
              ? formatMoney(product.averageCost, { grouping: false })
              : '',
        },
      ];
    });
    setPickerOpen(false);
  }

  async function handleSubmit() {
    const items = lines
      .map((line) => ({
        productId: line.product.id,
        quantity: line.quantity,
        unitCost: parseMoney(line.unitCostText) ?? 0,
      }))
      .filter((item) => item.quantity > 0);

    if (items.length === 0) return;

    if (!isOwner) {
      const missing = lines
        .filter((line) => (parseMoney(line.unitCostText) ?? 0) <= 0)
        .map((line) => line.product.id);
      if (missing.length > 0) {
        setMissingCost(new Set(missing));
        return;
      }
    }

    try {
      // Поставщика и примечания в форме нет — владелец попросил убрать.
      await createPurchase.mutateAsync({ items });

      toast.success(t('purchaseSaved'));
      setFormOpen(false);
      resetForm();
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-inset z-10 glass flex items-center justify-between gap-3 border-b border-border-base/60 px-4 py-3">
        <h1 className="font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.01em] text-text">{t('purchases')}</h1>

        <Button
          variant="primary"
          size="md"
          aria-label={t('newPurchase')}
          onClick={() => {
            resetForm();
            setFormOpen(true);
          }}
        >
          <Plus />
          <span className="hidden sm:inline">{t('newPurchase')}</span>
        </Button>
      </header>

      <div className="flex-1 p-4 pb-24">
        {isLoading ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-28 w-full rounded-2xl" />
            ))}
          </div>
        ) : !purchases || purchases.length === 0 ? (
          <EmptyState icon={<Truck />} title={t('nothingFound')} hint={t('newPurchase')} />
        ) : (
          <div className="flex flex-col gap-4">
            <ul
              aria-busy={isPlaceholderData}
              className={cn(
                'flex flex-col gap-3 transition-opacity duration-150',
                isPlaceholderData && 'pointer-events-none opacity-40',
              )}
            >
              {purchases.map((purchase) => (
                <li key={purchase.id}>
                  <Card className="px-4 py-3">
                    <div className="flex items-start gap-3">
                      <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand-text">
                        <Truck className="size-5" aria-hidden />
                      </span>

                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-bold text-text">
                          {t('purchaseNumber')} {purchase.number}
                        </p>
                        {/* Кто внёс — приход вносят и владелец, и кассир. Строка
                            переносится, а не обрезается: на узком телефоне
                            имя и поставщик иначе уходили под многоточие.
                            Поставщика больше не вводят, но у старых приходов
                            он остаётся виден. */}
                        <p className="text-xs wrap-break-word text-text-faint">
                          {new Date(purchase.createdAt).toLocaleDateString('ru-RU')}
                          {` · ${t('purchaseRecordedBy')}: ${purchase.userName}`}
                          {purchase.supplier ? ` · ${purchase.supplier}` : ''}
                          {` · ${purchase.items.reduce((sum, item) => sum + item.quantity, 0)} ${t('pieces')}`}
                        </p>
                      </div>

                      <Money value={purchase.total} size="lg" />
                    </div>

                    <ul className="mt-3 flex flex-col gap-0.5 border-t border-border-base/70 pt-2">
                      {purchase.items.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-3 text-sm"
                        >
                          <span className="truncate text-text-muted">{item.nameRu}</span>
                          <span className="shrink-0 nums text-text-faint">
                            {item.quantity} × <Money value={item.unitCost} size="sm" tone="muted" />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Card>
                </li>
              ))}
            </ul>
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={data?.total ?? 0}
              onPageChange={setPage}
            />
          </div>
        )}
      </div>

      {/* Новая накладная. */}
      <Dialog
        open={formOpen}
        onOpenChange={setFormOpen}
        title={t('newPurchase')}
        size="lg"
        footer={
          <div className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between">
              <span className="text-base font-semibold text-text-muted">{t('total')}</span>
              <Money value={total} size="xl" />
            </div>

            <Button
              variant="primary"
              size="lg"
              block
              disabled={lines.length === 0}
              loading={createPurchase.isPending}
              onClick={() => void handleSubmit()}
            >
              {t('postPurchase')}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <Button variant="secondary" size="lg" block onClick={() => setPickerOpen(true)}>
            <Plus />
            {t('addPosition')}
          </Button>

          {lines.length === 0 ? (
            <p className="py-6 text-center text-sm text-text-muted">{t('noPositions')}</p>
          ) : (
            <ul className="divide-y divide-border-base">
              {lines.map((line) => (
                <li key={line.product.id} className="flex flex-col gap-2 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-text">
                        {pickName(line.product)}
                      </p>
                      <p className="text-xs text-text-faint nums">{line.product.barcode}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setLines((current) =>
                          current.filter((entry) => entry.product.id !== line.product.id),
                        )
                      }
                      aria-label={t('delete')}
                      className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-danger hover:bg-danger-soft"
                    >
                      <Trash2 className="size-5" />
                    </button>
                  </div>

                  <div className="flex items-end gap-2">
                    <Input
                      label={t('quantity')}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      value={String(line.quantity)}
                      onChange={(event) => {
                        const next = Number(event.target.value);
                        setLines((current) =>
                          current.map((entry) =>
                            entry.product.id === line.product.id
                              ? { ...entry, quantity: Number.isFinite(next) ? Math.max(1, next) : 1 }
                              : entry,
                          ),
                        );
                      }}
                      className="nums"
                    />

                    <Input
                      label={t('costPrice')}
                      inputMode="decimal"
                      value={line.unitCostText}
                      onChange={(event) => setLineCost(line.product.id, event.target.value)}
                      placeholder="0.00"
                      aria-invalid={missingCost.has(line.product.id) || undefined}
                      className={cn(
                        'nums',
                        missingCost.has(line.product.id) && 'border-danger focus:border-danger',
                      )}
                    />

                    <div className="flex h-12 min-w-24 items-center justify-end">
                      <Money
                        value={line.quantity * (parseMoney(line.unitCostText) ?? 0)}
                        size="lg"
                      />
                    </div>
                  </div>

                  {/* Под строкой, а не под полем: так поля строки остаются
                      на одной линии. */}
                  {missingCost.has(line.product.id) && (
                    <p role="alert" className="text-sm font-medium text-danger">
                      {t('purchaseCostRequired')}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Dialog>

      <ProductPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onPick={addProduct}
        onCreateNew={() => setNewProductOpen(true)}
        excludeIds={lines.map((line) => line.product.id)}
      />

      {/* Новый товар прямо из прихода: сохранённый сразу встаёт строкой.
          Код, который уже есть в базе, тоже добавляет свой товар строкой. */}
      <ProductFormDialog
        product={null}
        open={newProductOpen}
        onOpenChange={setNewProductOpen}
        forPurchase
        onCreated={addProduct}
        onOpenExisting={(product) => {
          addProduct(product);
          setNewProductOpen(false);
        }}
      />
    </div>
  );
}

/** Выбор товара для накладной. Отдельным окном, чтобы не ломать форму. */
function ProductPickerDialog({
  open,
  onOpenChange,
  onPick,
  onCreateNew,
  excludeIds,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (product: ProductDto) => void;
  /** Пришла модель, которой нет в базе, — завести её. */
  onCreateNew: () => void;
  excludeIds: string[];
}) {
  const { t } = useTranslation();
  const [rawSearch, setRawSearch] = useState('');
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(rawSearch), 180);
    return () => clearTimeout(timer);
  }, [rawSearch]);

  useEffect(() => {
    if (!open) setRawSearch('');
  }, [open]);

  const { data: products } = useProducts({ search });
  const excluded = new Set(excludeIds);
  const visible = (products ?? []).filter((product) => !excluded.has(product.id));

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('addPosition')}
      size="md"
      // Окно открывается поверх накладной, и автофокус поля перехватывался
      // ею: курсор ставит само окно, иначе код со сканера уходил в никуда.
      initialFocus={searchRef}
    >
      <div className="flex flex-col gap-3">
        <SearchField
          ref={searchRef}
          value={rawSearch}
          onValueChange={setRawSearch}
          autoFocus
        />

        <Button variant="secondary" size="md" block onClick={onCreateNew}>
          <Plus />
          {t('newProduct')}
        </Button>

        <ul className="max-h-96 divide-y divide-border-base overflow-y-auto">
          {visible.map((product) => (
            <li key={product.id}>
              <button
                type="button"
                onClick={() => onPick(product)}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-1 py-3 text-left hover:bg-bg-subtle"
              >
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold text-text">
                    {pickName(product)}
                  </p>
                  <p className="text-xs text-text-faint nums">
                    {product.barcode} · {t('inStock')}: {product.stock}
                  </p>
                </div>

                <Money value={product.price} size="md" tone="brand" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
