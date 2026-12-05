import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  OrderDto,
  OrderInput,
  OrderListDto,
  OrderStatus,
  SaleDto,
  SellOrderInput,
} from '@chrono/shared';
import { api } from '@/shared/api/client';
import { PAGE_SIZE } from '@/shared/lib/use-page';
import { productKeys } from '@/entities/product/api';
import { saleKeys } from '@/entities/sale/api';
import { shiftKeys } from '@/entities/shift/api';
import { debtKeys } from '@/entities/debt/api';

export const orderKeys = {
  all: ['orders'] as const,
  list: (status: OrderStatus, search: string, page: number) =>
    ['orders', 'list', status, search, page] as const,
  detail: (id: string) => ['orders', 'detail', id] as const,
};

/** Страница заказов одной вкладки и счётчики всех вкладок. */
export function useOrders(status: OrderStatus, search: string, page: number) {
  return useQuery({
    queryKey: orderKeys.list(status, search, page),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({
        status,
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (search) params.set('search', search);
      return api.get<OrderListDto>(`/orders?${params}`, signal);
    },
    // Пока грузится другая страница или вкладка, на экране остаётся прежняя.
    placeholderData: keepPreviousData,
  });
}

export function useOrder(id: string | null) {
  return useQuery({
    queryKey: orderKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<OrderDto>(`/orders/${id}`, signal),
    enabled: Boolean(id),
  });
}

/**
 * Заказ меняет склад (бронь), поэтому после любой записи перечитываются и
 * заказы, и товары.
 */
function useOrderWrite<TInput>(write: (input: TInput) => Promise<OrderDto>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: (order) => {
      queryClient.setQueryData(orderKeys.detail(order.id), order);
      void queryClient.invalidateQueries({ queryKey: orderKeys.all });
      void queryClient.invalidateQueries({ queryKey: productKeys.all });
    },
  });
}

export function useCreateOrder() {
  return useOrderWrite((input: OrderInput) => api.post<OrderDto>('/orders', input));
}

export function useUpdateOrder() {
  return useOrderWrite(({ id, input }: { id: string; input: OrderInput }) =>
    api.put<OrderDto>(`/orders/${id}`, input),
  );
}

/** Удаление заказа владельцем: бронь снимается, заказ уходит в «Удалённые». */
export function useCancelOrder() {
  return useOrderWrite((id: string) => api.post<OrderDto>(`/orders/${id}/cancel`));
}

/**
 * Продажа заказа: появляется чек, меняются смена, отчёты, склад и, если в
 * долг, долги.
 */
export function useSellOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: SellOrderInput }) =>
      api.post<SaleDto>(`/orders/${id}/sell`, input),
    onSuccess: (sale) => {
      queryClient.setQueryData(saleKeys.detail(sale.id), sale);
      void queryClient.invalidateQueries({ queryKey: orderKeys.all });
      void queryClient.invalidateQueries({ queryKey: saleKeys.all });
      void queryClient.invalidateQueries({ queryKey: shiftKeys.all });
      void queryClient.invalidateQueries({ queryKey: productKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      if (sale.debt) void queryClient.invalidateQueries({ queryKey: debtKeys.all });
    },
  });
}
