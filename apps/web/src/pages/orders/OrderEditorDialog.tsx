import { useEffect, useMemo, useState } from 'react';
import {
  MapPin,
  MessageSquare,
  Minus,
  PackageSearch,
  Phone,
  Plus,
  UserRound,
  X,
} from 'lucide-react';
import {
  MoneyError,
  calculateSaleTotals,
  debtCustomerSchema,
  formatMoney,
  orderInputSchema,
  parseMoney,
  type OrderDto,
  type OrderInput,
  type ProductDto,
} from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { Button, Dialog, EmptyState, Input, Money, SearchField, toast } from '@/shared/ui';
import { useProducts } from '@/entities/product/api';
import { useCreateOrder, useUpdateOrder } from '@/entities/order/api';

/** Строка заказа в форме. */
interface Line {
  productId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  /** Скидка на позицию целиком — строкой, как её набирают. */
  discountText: string;
  /** Сколько штук можно взять: остаток склада плюс уже забронированное этим заказом. */
  available: number;
}

const EMPTY_FORM = { customerName: '', customerPhone: '', address: '', comment: '' };

/** Строки заказа из сохранённого: бронь этого заказа снова доступна ему же. */
function linesOf(order: OrderDto): Line[] {
  return order.items.map((item) => ({
    productId: item.productId,
    name: item.nameRu,
    unitPrice: item.unitPrice,
    quantity: item.quantity,
    discountText: item.discount > 0 ? formatMoney(item.discount, { grouping: false }) : '',
    available: Math.max(0, item.stock) + item.quantity,
  }));
}

/**
 * Новый заказ или правка существующего.
 *
 * Товары ищутся по каталогу, и сразу видно, сколько их на складе: больше
 * остатка не добавить — сервер всё равно не забронирует. Цена берётся из
 * каталога; у товара, который уже был в заказе, остаётся обещанная клиенту.
 */
export function OrderEditorDialog({
  open,
  order,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  /** null — новый заказ. */
  order: OrderDto | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (order: OrderDto) => void;
}) {
  const { t } = useTranslation();
  const createOrder = useCreateOrder();
  const updateOrder = useUpdateOrder();

  const [form, setForm] = useState(EMPTY_FORM);
  const [lines, setLines] = useState<Line[]>([]);
  const [tried, setTried] = useState(false);
  const [rawSearch, setRawSearch] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm(
      order
        ? {
            customerName: order.customerName,
            customerPhone: order.customerPhone,
            address: order.address ?? '',
            comment: order.comment ?? '',
          }
        : EMPTY_FORM,
    );
    setLines(order ? linesOf(order) : []);
    setTried(false);
    setRawSearch('');
    setSearch('');
  }, [open, order]);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(rawSearch.trim()), 180);
    return () => clearTimeout(timer);
  }, [rawSearch]);

  const { data: products, isFetching } = useProducts({ search });
  const results = useMemo(() => {
    if (!search) return [];
    const taken = new Set(lines.map((line) => line.productId));
    return (products ?? []).filter((product) => !taken.has(product.id)).slice(0, 8);
  }, [products, search, lines]);

  function update(field: keyof typeof EMPTY_FORM, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function addProduct(product: ProductDto) {
    if (product.stock < 1) return;
    setLines((current) => [
      ...current,
      {
        productId: product.id,
        name: pickName(product),
        unitPrice: product.price,
        quantity: 1,
        discountText: '',
        available: product.stock,
      },
    ]);
    setRawSearch('');
    setSearch('');
  }

  function changeLine(productId: string, patch: Partial<Line>) {
    setLines((current) =>
      current.map((line) => (line.productId === productId ? { ...line, ...patch } : line)),
    );
  }

  // Итог считается тем же кодом, что на сервере: сумма в форме и в заказе
  // не разойдутся.
  const discounts = lines.map((line) => parseMoney(line.discountText || '0'));
  const badDiscount = new Set(
    lines
      .filter(
        (line, index) =>
          discounts[index] === null || (discounts[index] ?? 0) > line.unitPrice * line.quantity,
      )
      .map((line) => line.productId),
  );
  let totals: ReturnType<typeof calculateSaleTotals> | null = null;
  if (lines.length > 0 && badDiscount.size === 0) {
    try {
      totals = calculateSaleTotals(
        lines.map((line, index) => ({
          productId: line.productId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          discount: discounts[index] ?? 0,
        })),
      );
    } catch (error) {
      if (!(error instanceof MoneyError)) throw error;
    }
  }

  const input: OrderInput | null = (() => {
    const parsed = orderInputSchema.safeParse({
      customerName: form.customerName,
      customerPhone: form.customerPhone,
      ...(form.address.trim() ? { address: form.address } : {}),
      ...(form.comment.trim() ? { comment: form.comment } : {}),
      items: lines.map((line, index) => ({
        productId: line.productId,
        quantity: line.quantity,
        discount: discounts[index] ?? 0,
      })),
    });
    return parsed.success ? parsed.data : null;
  })();

  const nameInvalid = form.customerName.trim().length < 2;
  const phoneInvalid = !debtCustomerSchema.shape.phone.safeParse(form.customerPhone).success;
  const saving = createOrder.isPending || updateOrder.isPending;

  async function handleSave() {
    setTried(true);
    if (!input || badDiscount.size > 0 || lines.length === 0) return;
    try {
      const saved = order
        ? await updateOrder.mutateAsync({ id: order.id, input })
        : await createOrder.mutateAsync(input);
      // Подтверждение — сама карточка заказа, которая сразу открывается.
      // Всплывающее сообщение внизу закрыло бы в ней кнопку «Продать».
      onSaved(saved);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={order ? `${t('editOrder')} № ${order.number}` : t('newOrder')}
      size="lg"
      footer={
        <div className="flex flex-col gap-3">
          {totals && (
            <div className="flex items-baseline justify-between gap-3 rounded-2xl border border-border-base bg-bg/70 px-4 py-3">
              <span className="text-base font-semibold text-text-muted">{t('total')}</span>
              <span data-testid="order-editor-total">
                <Money value={totals.total} size="xl" currency />
              </span>
            </div>
          )}
          <Button
            variant="primary"
            size="lg"
            block
            loading={saving}
            onClick={() => void handleSave()}
            data-testid="order-save"
          >
            {t('save')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5" data-testid="order-editor">
        {/* Клиент */}
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label={t('customerName')}
            value={form.customerName}
            onChange={(event) => update('customerName', event.target.value)}
            autoComplete="off"
            leading={<UserRound />}
            error={tried && nameInvalid ? t('debtNameRequired') : undefined}
          />
          <Input
            label={t('customerPhone')}
            type="tel"
            inputMode="tel"
            value={form.customerPhone}
            onChange={(event) => update('customerPhone', event.target.value)}
            autoComplete="off"
            placeholder="+992"
            leading={<Phone />}
            error={tried && phoneInvalid ? t('debtPhoneRequired') : undefined}
          />
          <Input
            label={`${t('orderAddress')} · ${t('optional')}`}
            value={form.address}
            onChange={(event) => update('address', event.target.value)}
            maxLength={240}
            autoComplete="off"
            leading={<MapPin />}
          />
          <Input
            label={`${t('orderComment')} · ${t('optional')}`}
            value={form.comment}
            onChange={(event) => update('comment', event.target.value)}
            maxLength={500}
            autoComplete="off"
            leading={<MessageSquare />}
          />
        </div>

        {/* Товары */}
        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-sm font-medium text-text-muted">{t('products')}</p>
            <p className="text-xs text-text-faint">{t('orderReservedHint')}</p>
          </div>

          {lines.length > 0 && (
            <ul className="flex flex-col divide-y divide-border-base rounded-2xl border border-border-base bg-surface">
              {lines.map((line) => {
                const lineTotal =
                  line.unitPrice * line.quantity - (parseMoney(line.discountText || '0') ?? 0);
                return (
                  <li
                    key={line.productId}
                    className="flex flex-col gap-3 px-4 py-3"
                    data-testid="order-line"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block text-[15px] font-semibold text-text">
                          {line.name}
                        </span>
                        <span className="block text-xs text-text-muted nums">
                          <Money value={line.unitPrice} size="sm" tone="muted" /> ·{' '}
                          {t('orderInStock')}: {line.available}
                        </span>
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`${t('delete')}: ${line.name}`}
                        onClick={() =>
                          setLines((current) =>
                            current.filter((entry) => entry.productId !== line.productId),
                          )
                        }
                        className="-mr-2 -mt-1 shrink-0"
                      >
                        <X />
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div
                        className="flex items-center gap-2"
                        role="group"
                        aria-label={t('quantity')}
                      >
                        <Button
                          variant="secondary"
                          size="icon"
                          aria-label={`${t('quantity')} −1`}
                          disabled={line.quantity <= 1}
                          onClick={() =>
                            changeLine(line.productId, { quantity: line.quantity - 1 })
                          }
                        >
                          <Minus />
                        </Button>
                        <span
                          className="w-10 text-center text-lg font-bold nums text-text"
                          data-testid="order-line-quantity"
                        >
                          {line.quantity}
                        </span>
                        <Button
                          variant="secondary"
                          size="icon"
                          aria-label={`${t('quantity')} +1`}
                          disabled={line.quantity >= line.available}
                          title={
                            line.quantity >= line.available ? t('orderNoMoreStock') : undefined
                          }
                          onClick={() =>
                            changeLine(line.productId, { quantity: line.quantity + 1 })
                          }
                        >
                          <Plus />
                        </Button>
                      </div>

                      <div className="flex items-center gap-3">
                        <label className="flex items-center gap-2 text-sm text-text-muted">
                          {t('discount')}
                          <input
                            inputMode="decimal"
                            value={line.discountText}
                            onChange={(event) =>
                              changeLine(line.productId, { discountText: event.target.value })
                            }
                            placeholder="0.00"
                            aria-label={`${t('discount')}: ${line.name}`}
                            title={t('orderDiscountHint')}
                            className={cn(
                              'h-11 w-24 rounded-xl border border-border-base bg-bg-subtle px-3 text-right',
                              'text-base font-semibold nums text-text',
                              'focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25',
                              badDiscount.has(line.productId) &&
                                'border-danger focus:border-danger focus:ring-danger/25',
                            )}
                          />
                        </label>
                        <Money
                          value={Math.max(0, lineTotal)}
                          size="lg"
                          className="min-w-24 text-right"
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {tried && lines.length === 0 && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {t('orderNoItems')}
            </p>
          )}

          {/* Поиск товара в каталоге */}
          <div className="flex flex-col gap-2">
            <SearchField
              value={rawSearch}
              onValueChange={setRawSearch}
              placeholder={t('orderProductSearch')}
              aria-label={t('orderAddProduct')}
            />
            {search && (
              <ul
                className={cn(
                  'flex flex-col divide-y divide-border-base overflow-hidden rounded-2xl border border-border-base bg-surface transition-opacity',
                  (isFetching || rawSearch.trim() !== search) && 'opacity-60',
                )}
                data-testid="order-product-results"
              >
                {results.length === 0 ? (
                  <li>
                    <EmptyState icon={<PackageSearch />} title={t('nothingFound')} />
                  </li>
                ) : (
                  results.map((product) => {
                    const outOfStock = product.stock < 1;
                    return (
                      <li key={product.id}>
                        <button
                          type="button"
                          disabled={outOfStock}
                          onClick={() => addProduct(product)}
                          className={cn(
                            'flex w-full min-h-14 cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors',
                            'hover:bg-bg-subtle disabled:cursor-not-allowed disabled:opacity-50',
                          )}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-medium text-text">
                              {pickName(product)}
                            </span>
                            <span
                              className={cn(
                                'block text-xs nums',
                                outOfStock ? 'font-semibold text-danger' : 'text-text-muted',
                              )}
                            >
                              {outOfStock
                                ? t('orderOutOfStock')
                                : `${t('orderInStock')}: ${product.stock}`}
                            </span>
                          </span>
                          <Money value={product.price} size="md" />
                          {!outOfStock && (
                            <Plus className="size-5 shrink-0 text-brand-text" aria-hidden />
                          )}
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
