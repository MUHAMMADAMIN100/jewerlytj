import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreatePurchaseInput,
  CreateReturnInput,
  CreateSaleInput,
  Paged,
  PaymentMethod,
  PurchaseDto,
  ReturnDto,
  SaleDto,
  SalesSummaryDto,
} from '@chrono/shared';
import { api } from '@/shared/api/client';
import { PAGE_SIZE } from '@/shared/lib/use-page';
import { productKeys } from '@/entities/product/api';
import { shiftKeys } from '@/entities/shift/api';
import { debtKeys } from '@/entities/debt/api';

/** Фильтры истории продаж. Пустое поле — без ограничения. */
export interface SalesFilters {
  search: string;
  /** Период — местные даты по Душанбе, обе или ни одной. */
  from?: string;
  to?: string;
  method?: PaymentMethod;
  /** Банк — только вместе с безналом. */
  channelId?: string;
}

function salesQuery(filters: SalesFilters): string {
  const params = new URLSearchParams();
  if (filters.search) params.set('search', filters.search);
  if (filters.from && filters.to) {
    params.set('from', filters.from);
    params.set('to', filters.to);
  }
  if (filters.method) params.set('method', filters.method);
  if (filters.method === 'CASHLESS' && filters.channelId) {
    params.set('channelId', filters.channelId);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

export const saleKeys = {
  all: ['sales'] as const,
  list: (filters: SalesFilters) => ['sales', 'list', salesQuery(filters)] as const,
  page: (filters: SalesFilters, page: number) =>
    ['sales', 'page', salesQuery(filters), page] as const,
  summary: (filters: SalesFilters) => ['sales', 'summary', salesQuery(filters)] as const,
  detail: (id: string) => ['sales', 'detail', id] as const,
  byNumber: (number: number) => ['sales', 'number', number] as const,
};

export const purchaseKeys = {
  all: ['purchases'] as const,
  page: (page: number) => ['purchases', 'page', page] as const,
};
export const returnKeys = { all: ['returns'] as const };

export function useSales(filters: SalesFilters) {
  return useQuery({
    queryKey: saleKeys.list(filters),
    queryFn: ({ signal }) => api.get<SaleDto[]>(`/sales${salesQuery(filters)}`, signal),
    placeholderData: (previous) => previous,
  });
}

/**
 * Страница истории продаж по 10 чеков и сколько их всего под фильтром.
 * Сервер отдаёт любую страницу — доступны все чеки, а не только последние.
 */
export function useSalesPage(filters: SalesFilters, page: number) {
  const base = salesQuery(filters);
  const paging = `page=${page}&pageSize=${PAGE_SIZE}`;
  return useQuery({
    queryKey: saleKeys.page(filters, page),
    queryFn: ({ signal }) =>
      api.get<Paged<SaleDto>>(`/sales${base ? `${base}&` : '?'}${paging}`, signal),
    placeholderData: (previous) => previous,
  });
}

/** Сколько чеков под фильтром и на какую сумму — считает сервер по всем, а не по показанным. */
export function useSalesSummary(filters: SalesFilters) {
  return useQuery({
    queryKey: saleKeys.summary(filters),
    queryFn: ({ signal }) =>
      api.get<SalesSummaryDto>(`/sales/summary${salesQuery(filters)}`, signal),
    placeholderData: (previous) => previous,
  });
}

/** Продажи за местный день по Душанбе — для окна по клику на столбец графика. */
export function useSalesOfDay(date: string | null) {
  return useQuery({
    queryKey: [...saleKeys.all, 'day', date] as const,
    queryFn: ({ signal }) => api.get<SaleDto[]>(`/sales?from=${date}&to=${date}`, signal),
    enabled: date !== null,
  });
}

export function useSale(id: string | null) {
  return useQuery({
    queryKey: saleKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<SaleDto>(`/sales/${id}`, signal),
    enabled: Boolean(id),
  });
}

/**
 * Проведение продажи.
 *
 * Идентификатор чека приходит с клиента и служит ключом идемпотентности:
 * повтор после обрыва связи не создаёт второй чек, поэтому кнопку «повторить»
 * можно нажимать без опаски.
 */
export function useCreateSale() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateSaleInput) => api.post<SaleDto>('/sales', input),
    onSuccess: (sale) => {
      queryClient.setQueryData(saleKeys.detail(sale.id), sale);
      void queryClient.invalidateQueries({ queryKey: saleKeys.all });
      void queryClient.invalidateQueries({ queryKey: shiftKeys.current });
      // Остатки поправит сокет, но инициатор продажи должен увидеть их
      // сразу, даже если событие по какой-то причине не дойдёт.
      void queryClient.invalidateQueries({ queryKey: productKeys.all });
      if (sale.debt) void queryClient.invalidateQueries({ queryKey: debtKeys.all });
    },
  });
}

/**
 * Удаление чека владельцем. Чек остаётся в истории с отметкой, а смена,
 * отчёты, склад и долги пересчитываются — их и перечитываем.
 */
export function useCancelSale() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.post<SaleDto>(`/sales/${id}/cancel`),
    onSuccess: (sale) => {
      queryClient.setQueryData(saleKeys.detail(sale.id), sale);
      void queryClient.invalidateQueries({ queryKey: saleKeys.all });
      void queryClient.invalidateQueries({ queryKey: shiftKeys.all });
      void queryClient.invalidateQueries({ queryKey: productKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      if (sale.debt) void queryClient.invalidateQueries({ queryKey: debtKeys.all });
    },
  });
}

export function useCreateReturn() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateReturnInput) => api.post<ReturnDto>('/returns', input),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: saleKeys.detail(created.saleId) });
      void queryClient.invalidateQueries({ queryKey: saleKeys.all });
      void queryClient.invalidateQueries({ queryKey: returnKeys.all });
      void queryClient.invalidateQueries({ queryKey: shiftKeys.current });
      void queryClient.invalidateQueries({ queryKey: productKeys.all });
      // Возврат из чека «в долг» уменьшил долг.
      if (created.debtWrittenOff > 0)
        void queryClient.invalidateQueries({ queryKey: debtKeys.all });
    },
  });
}

/** Накладные по страницам: доступны все, а не только последние 50. */
export function usePurchasesPage(page: number) {
  return useQuery({
    queryKey: purchaseKeys.page(page),
    queryFn: ({ signal }) =>
      api.get<Paged<PurchaseDto>>(`/purchases?page=${page}&pageSize=${PAGE_SIZE}`, signal),
    placeholderData: (previous) => previous,
  });
}

export function useCreatePurchase() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreatePurchaseInput) => api.post<PurchaseDto>('/purchases', input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: purchaseKeys.all });
      void queryClient.invalidateQueries({ queryKey: productKeys.all });
    },
  });
}
