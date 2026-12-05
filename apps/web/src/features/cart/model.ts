import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import {
  calculateSaleTotals,
  percentOf,
  type Diram,
  type ProductDto,
  type SaleTotals,
} from '@chrono/shared';

/**
 * Корзина.
 *
 * Живёт целиком в браузере и не обращается к серверу ни разу до нажатия
 * «Оплатить». Добавление товара, изменение количества и скидка происходят
 * мгновенно — именно это кассир и видит как скорость работы кассы.
 *
 * Содержимое переживает перезагрузку страницы: телефон может усыпить вкладку
 * посреди продажи, и терять набранную корзину недопустимо.
 */

export interface CartItem {
  productId: string;
  nameRu: string;
  nameTj: string;
  barcode: string;
  unitPrice: Diram;
  quantity: number;
  /** Скидка на позицию целиком, в дирамах. */
  discount: Diram;
  /**
   * Скидка, заданная процентом, в сотых долях процента. Пока она задана,
   * сумма скидки пересчитывается от стоимости позиции при каждом изменении
   * количества. null — скидка задана суммой.
   */
  discountPercent?: number | null;
  /** Остаток на складе на момент добавления — только для предупреждения. */
  stock: number;
  /** Обложка товара — чтобы корзина показывала фото, а не только название. */
  photoId?: string | null;
  /** Отметка времени последнего изменения: для подсветки строки. */
  touchedAt: number;
  /**
   * Категория — только для цвета кружка, чтобы он совпадал с каталогом.
   * В корзинах, сохранённых до появления поля, её нет.
   */
  categoryId?: string | null;
}

/** Всё, что нужно, чтобы вернуть корзину в прежнее состояние. */
export interface CartSnapshot {
  items: CartItem[];
  orderDiscount: Diram;
  orderDiscountPercent: number | null;
}

interface CartState extends CartSnapshot {
  add: (product: ProductDto, quantity?: number) => void;
  setQuantity: (productId: string, quantity: number) => void;
  increment: (productId: string, delta: number) => void;
  remove: (productId: string) => void;
  setItemDiscount: (productId: string, discount: Diram) => void;
  setItemDiscountPercent: (productId: string, basisPoints: number) => void;
  setOrderDiscount: (discount: Diram) => void;
  setOrderDiscountPercent: (basisPoints: number) => void;
  clear: () => void;
  /** Восстанавливает корзину целиком — с позициями и всеми скидками. */
  restore: (snapshot: CartSnapshot) => void;
}

/**
 * Позиция с новым количеством.
 *
 * Процентная скидка пересчитывается от новой стоимости, а скидка суммой
 * урезается, если стала больше позиции, — иначе чек ушёл бы в минус.
 */
function withQuantity(item: CartItem, quantity: number): CartItem {
  const gross = item.unitPrice * quantity;
  const discount =
    item.discountPercent != null
      ? percentOf(gross, item.discountPercent)
      : Math.min(item.discount, gross);
  return { ...item, quantity, discount, touchedAt: Date.now() };
}

/** Снимок корзины для «Вернуть в корзину» после несохранённого чека. */
export function takeCartSnapshot(): CartSnapshot {
  const { items, orderDiscount, orderDiscountPercent } = useCartStore.getState();
  return { items, orderDiscount, orderDiscountPercent };
}

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      items: [],
      orderDiscount: 0,
      orderDiscountPercent: null,

      add: (product, quantity = 1) =>
        set((state) => {
          const existing = state.items.find((item) => item.productId === product.id);

          // Повторное сканирование того же товара увеличивает количество, а не
          // добавляет вторую строку: иначе чек из десяти одинаковых ремешков
          // превращается в десять строк.
          if (existing) {
            return {
              items: state.items.map((item) =>
                item.productId === product.id ? withQuantity(item, item.quantity + quantity) : item,
              ),
            };
          }

          const item: CartItem = {
            productId: product.id,
            nameRu: product.nameRu,
            nameTj: product.nameTj,
            barcode: product.barcode,
            unitPrice: product.price,
            quantity,
            discount: 0,
            discountPercent: null,
            stock: product.stock,
            photoId: product.photoIds[0] ?? null,
            touchedAt: Date.now(),
            categoryId: product.categoryId,
          };

          // Новая позиция встаёт наверх: она сейчас в фокусе внимания.
          return { items: [item, ...state.items] };
        }),

      setQuantity: (productId, quantity) =>
        set((state) => ({
          items:
            quantity <= 0
              ? state.items.filter((item) => item.productId !== productId)
              : state.items.map((item) =>
                  item.productId === productId ? withQuantity(item, quantity) : item,
                ),
        })),

      increment: (productId, delta) =>
        set((state) => {
          const item = state.items.find((entry) => entry.productId === productId);
          if (!item) return state;
          const quantity = item.quantity + delta;

          return {
            items:
              quantity <= 0
                ? state.items.filter((entry) => entry.productId !== productId)
                : state.items.map((entry) =>
                    entry.productId === productId ? withQuantity(entry, quantity) : entry,
                  ),
          };
        }),

      remove: (productId) =>
        set((state) => ({ items: state.items.filter((item) => item.productId !== productId) })),

      setItemDiscount: (productId, discount) =>
        set((state) => ({
          items: state.items.map((item) =>
            item.productId === productId
              ? {
                  ...item,
                  discount: Math.max(0, Math.min(discount, item.unitPrice * item.quantity)),
                  discountPercent: null,
                }
              : item,
          ),
        })),

      setItemDiscountPercent: (productId, basisPoints) =>
        set((state) => ({
          items: state.items.map((item) =>
            item.productId === productId
              ? {
                  ...item,
                  discount: percentOf(item.unitPrice * item.quantity, basisPoints),
                  discountPercent: basisPoints,
                }
              : item,
          ),
        })),

      setOrderDiscount: (discount) =>
        set({ orderDiscount: Math.max(0, discount), orderDiscountPercent: null }),

      // Сумма скидки на чек при проценте не хранится: её выводит
      // useCartTotals из текущего состава корзины.
      setOrderDiscountPercent: (basisPoints) =>
        set({ orderDiscount: 0, orderDiscountPercent: basisPoints }),

      clear: () => set({ items: [], orderDiscount: 0, orderDiscountPercent: null }),

      restore: (snapshot) =>
        set({
          items: snapshot.items.map((item) => ({ ...item, touchedAt: Date.now() })),
          orderDiscount: snapshot.orderDiscount,
          orderDiscountPercent: snapshot.orderDiscountPercent,
        }),
    }),
    {
      name: 'chrono.cart',
      storage: createJSONStorage(() => localStorage),
      // Отметки времени нужны только для подсветки в текущей сессии.
      partialize: (state) => ({
        items: state.items.map((item) => ({ ...item, touchedAt: 0 })),
        orderDiscount: state.orderDiscount,
        orderDiscountPercent: state.orderDiscountPercent,
      }),
    },
  ),
);

/**
 * Итоги корзины.
 *
 * Считаются тем же кодом, что и на сервере. Пустая корзина отдаёт нули, а не
 * бросает ошибку: экран кассы рисуется и без товара.
 */
export function useCartTotals(): SaleTotals {
  const items = useCartStore((state) => state.items);
  const orderDiscount = useCartStore((state) => state.orderDiscount);
  const orderDiscountPercent = useCartStore((state) => state.orderDiscountPercent);

  if (items.length === 0) {
    return {
      lines: [],
      subtotal: 0,
      itemDiscountTotal: 0,
      orderDiscount: 0,
      discountTotal: 0,
      total: 0,
    };
  }

  const afterItemDiscounts = items.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity - item.discount,
    0,
  );

  // Процентная скидка на чек считается от текущего состава корзины. Скидка
  // суммой могла остаться от прошлого состава и превысить её — тогда она
  // урезается до максимума, без ошибки на экране.
  const safeOrderDiscount =
    orderDiscountPercent != null
      ? percentOf(afterItemDiscounts, orderDiscountPercent)
      : Math.min(orderDiscount, afterItemDiscounts);

  return calculateSaleTotals(
    items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discount: item.discount,
    })),
    safeOrderDiscount,
  );
}

/** Сколько всего единиц товара в корзине. Для значка на кнопке. */
export function useCartCount(): number {
  return useCartStore((state) => state.items.reduce((sum, item) => sum + item.quantity, 0));
}
