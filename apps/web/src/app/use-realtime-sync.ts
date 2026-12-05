import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { SocketEvent, type ProductDto } from '@chrono/shared';
import { connectSocket, onConnectionChange, subscribe } from '@/shared/api/socket';
import { productKeys } from '@/entities/product/api';
import { purchaseKeys, saleKeys } from '@/entities/sale/api';
import { shiftKeys } from '@/entities/shift/api';
import { settingsKeys } from '@/entities/settings/api';
import { categoryKeys } from '@/entities/product/api';
import { paymentChannelKeys } from '@/entities/payment-channel/api';
import { debtKeys } from '@/entities/debt/api';
import { orderKeys } from '@/entities/order/api';
import { expenseKeys } from '@/entities/expense/api';
import { useAuthStore } from '@/entities/auth/model';
import { useConnectionStore } from './connection-store';

/** Переносит в пришедшую карточку себестоимость, уже известную этому клиенту. */
function withKnownCost(incoming: ProductDto, current: ProductDto | undefined): ProductDto {
  return current?.averageCost === undefined
    ? incoming
    : { ...incoming, averageCost: current.averageCost };
}

/**
 * Синхронизация с сервером в реальном времени.
 *
 * События правят кэш точечно через setQueryData, а не сбрасывают его: пришло
 * изменение остатка — правим одно число в памяти. Инвалидация вызвала бы
 * повторный запрос всего каталога на каждую продажу соседней кассы, и на
 * мобильной сети это ощущалось бы как подтормаживание.
 */
export function useRealtimeSync(): void {
  const queryClient = useQueryClient();
  const status = useAuthStore((state) => state.status);
  const setConnected = useConnectionStore((state) => state.setConnected);

  useEffect(() => {
    if (status !== 'authenticated') return;

    connectSocket();
    const unsubscribers: Array<() => void> = [];

    // После обрыва события за время простоя потеряны: соседняя касса могла
    // продать товар, владелец — поменять цену. Кэш перечитывается целиком.
    let wasConnected = true;
    unsubscribers.push(
      onConnectionChange((connected) => {
        setConnected(connected);
        if (connected && !wasConnected) void queryClient.invalidateQueries();
        wasConnected = connected;
      }),
    );

    unsubscribers.push(
      subscribe(SocketEvent.STOCK_CHANGED, (changes) => {
        const stockById = new Map(changes.map((change) => [change.productId, change.stock]));

        // Правятся все списки товаров сразу: у кассира может быть открыт и
        // поиск, и категория, и список заканчивающихся.
        queryClient.setQueriesData<ProductDto[]>(
          { queryKey: productKeys.all },
          (products) =>
            Array.isArray(products)
              ? products.map((product) =>
                  stockById.has(product.id)
                    ? { ...product, stock: stockById.get(product.id)! }
                    : product,
                )
              : products,
        );

        for (const change of changes) {
          queryClient.setQueryData<ProductDto>(productKeys.detail(change.productId), (product) =>
            product ? { ...product, stock: change.stock } : product,
          );
        }

        // Сводку по категориям проще перечитать, чем пересчитать: в событии
        // нет ни категории товара, ни прежнего остатка. Она маленькая и
        // перечитывается, только пока открыты «Товары».
        void queryClient.invalidateQueries({ queryKey: categoryKeys.stock });
        // Товар закончился или пришёл — меняются раздел «Нет в наличии» и
        // число в меню. Остаток в его списке уже поправлен выше, а новые
        // закончившиеся товары приносит только сервер.
        void queryClient.invalidateQueries({ queryKey: productKeys.outOfStock });

        // Приход, в том числе с соседней кассы: список приходов перечитывается.
        // Владелец перечитывает и каталог — приход меняет закупочную цену, а в
        // событии её нет: его получают и кассиры.
        if (changes.some((change) => change.kind === 'PURCHASE')) {
          void queryClient.invalidateQueries({ queryKey: purchaseKeys.all });
          if (useAuthStore.getState().user?.role === 'OWNER') {
            void queryClient.invalidateQueries({ queryKey: productKeys.all });
          }
        }
      }),
    );

    unsubscribers.push(
      subscribe(SocketEvent.PRODUCT_UPSERTED, (incoming) => {
        // Событие приходит в кассирском виде, без закупочной цены. У владельца
        // она уже лежит в кэше и сохраняется; его собственные правки и приход
        // перечитывают каталог и приносят свежую себестоимость.
        queryClient.setQueryData<ProductDto>(productKeys.detail(incoming.id), (current) =>
          withKnownCost(incoming, current),
        );

        // Нового товара (или вернувшегося из архива) в списках ещё нет, а в
        // каком месте и под каким поиском он должен появиться, знает только
        // сервер. Такие списки перечитываются; остальные правятся на месте.
        const lists = queryClient.getQueriesData<ProductDto[]>({ queryKey: productKeys.all });
        const known = lists.some(
          ([, products]) =>
            Array.isArray(products) && products.some((product) => product.id === incoming.id),
        );
        if (!known && !incoming.archived) {
          void queryClient.invalidateQueries({ queryKey: productKeys.all });
        }

        queryClient.setQueriesData<ProductDto[]>({ queryKey: productKeys.all }, (products) => {
          if (!Array.isArray(products)) return products;
          const index = products.findIndex((product) => product.id === incoming.id);
          if (index === -1) return products;
          // Архивный товар уходит с кассы, а не остаётся в ней с новыми данными.
          if (incoming.archived && !products[index]!.archived) {
            return products.filter((product) => product.id !== incoming.id);
          }

          const next = [...products];
          next[index] = withKnownCost(incoming, products[index]);
          return next;
        });

        // Новый товар, другая категория или возврат из архива меняют сводку.
        void queryClient.invalidateQueries({ queryKey: categoryKeys.stock });
        // Новый товар с нулевым остатком сразу «нет в наличии».
        void queryClient.invalidateQueries({ queryKey: productKeys.outOfStock });
      }),
    );

    unsubscribers.push(
      subscribe(SocketEvent.PRODUCT_ARCHIVED, ({ productId }) => {
        queryClient.setQueriesData<ProductDto[]>({ queryKey: productKeys.all }, (products) =>
          Array.isArray(products)
            ? products.filter((product) => product.id !== productId)
            : products,
        );
        // Архивный товар в сводку по категориям не входит.
        void queryClient.invalidateQueries({ queryKey: categoryKeys.stock });
        // И в «Нет в наличии» тоже.
        void queryClient.invalidateQueries({ queryKey: productKeys.outOfStock });
      }),
    );

    // Чужая продажа меняет только сводки: сам чек чужой смены на экране не
    // нужен, а вот итоги дня и смены обновить стоит.
    unsubscribers.push(
      subscribe(SocketEvent.SALE_CREATED, () => {
        void queryClient.invalidateQueries({ queryKey: saleKeys.all });
        void queryClient.invalidateQueries({ queryKey: shiftKeys.current });
      }),
    );

    // Владелец удалил чек: история, смена и отчёты у всех пересчитываются.
    // Остатки поправит событие склада, долги — событие долга.
    unsubscribers.push(
      subscribe(SocketEvent.SALE_CANCELED, () => {
        void queryClient.invalidateQueries({ queryKey: saleKeys.all });
        void queryClient.invalidateQueries({ queryKey: shiftKeys.all });
        void queryClient.invalidateQueries({ queryKey: ['reports'] });
      }),
    );

    // Заказ с сайта внесли, изменили, продали или удалили на другой кассе.
    // Остатки поправит событие склада.
    unsubscribers.push(
      subscribe(SocketEvent.ORDER_CHANGED, ({ orderId }) => {
        void queryClient.invalidateQueries({ queryKey: orderKeys.all });
        void queryClient.invalidateQueries({ queryKey: orderKeys.detail(orderId) });
      }),
    );

    // У чека поменялось не денежное — например, дошёл смс-чек.
    unsubscribers.push(
      subscribe(SocketEvent.SALE_UPDATED, ({ saleId }) => {
        void queryClient.invalidateQueries({ queryKey: saleKeys.detail(saleId) });
        void queryClient.invalidateQueries({ queryKey: saleKeys.all });
      }),
    );

    unsubscribers.push(
      subscribe(SocketEvent.RETURN_CREATED, () => {
        void queryClient.invalidateQueries({ queryKey: saleKeys.all });
        void queryClient.invalidateQueries({ queryKey: shiftKeys.current });
      }),
    );

    unsubscribers.push(
      subscribe(SocketEvent.SHIFT_OPENED, () => {
        void queryClient.invalidateQueries({ queryKey: shiftKeys.all });
      }),
    );

    unsubscribers.push(
      subscribe(SocketEvent.SHIFT_CLOSED, () => {
        void queryClient.invalidateQueries({ queryKey: shiftKeys.all });
      }),
    );

    unsubscribers.push(
      subscribe(SocketEvent.SETTINGS_UPDATED, (settings) => {
        queryClient.setQueryData(settingsKeys.all, settings);
      }),
    );

    unsubscribers.push(
      subscribe(SocketEvent.CATEGORY_UPSERTED, () => {
        void queryClient.invalidateQueries({ queryKey: categoryKeys.all });
      }),
    );

    // Владелец добавил или скрыл банк — кнопки на кассе меняются сразу, а
    // смена перечитывается, чтобы разбивка безнала показала новый список.
    unsubscribers.push(
      subscribe(SocketEvent.PAYMENT_CHANNELS_CHANGED, (channels) => {
        queryClient.setQueryData(paymentChannelKeys.all, channels);
        void queryClient.invalidateQueries({ queryKey: shiftKeys.current });
      }),
    );

    // Долг создан, погашен или уменьшен возвратом на любой кассе: списки,
    // открытая карточка и смена (наличные погашений в ящике) — заново.
    unsubscribers.push(
      subscribe(SocketEvent.DEBT_CHANGED, () => {
        void queryClient.invalidateQueries({ queryKey: debtKeys.all });
        void queryClient.invalidateQueries({ queryKey: shiftKeys.all });
      }),
    );

    // Расход записали, исправили или удалили на другом устройстве: список,
    // «Должно быть в кассе» смены (если он из кассы) и отчёты — заново.
    unsubscribers.push(
      subscribe(SocketEvent.EXPENSE_CHANGED, () => {
        void queryClient.invalidateQueries({ queryKey: expenseKeys.all });
        void queryClient.invalidateQueries({ queryKey: shiftKeys.all });
        void queryClient.invalidateQueries({ queryKey: ['reports'] });
      }),
    );

    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe();
    };
  }, [status, queryClient, setConnected]);
}
