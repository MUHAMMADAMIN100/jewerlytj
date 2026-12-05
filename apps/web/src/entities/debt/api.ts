import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DebtDetailsDto, DebtListDto, DebtQuery, RepayDebtInput } from '@chrono/shared';
import { api } from '@/shared/api/client';
import { PAGE_SIZE } from '@/shared/lib/use-page';
import { shiftKeys } from '@/entities/shift/api';

export type DebtFilter = DebtQuery['status'];

export const debtKeys = {
  all: ['debts'] as const,
  list: (status: DebtFilter, search: string, page: number) =>
    ['debts', 'list', status, search, page] as const,
  detail: (id: string) => ['debts', 'detail', id] as const,
};

/**
 * Список долгов со сводкой. Обновляется сокетом: новый долг с соседней
 * кассы или погашение появляются без перезагрузки.
 */
export function useDebts(status: DebtFilter, search: string, page: number) {
  return useQuery({
    queryKey: debtKeys.list(status, search, page),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({
        status,
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (search) params.set('search', search);
      return api.get<DebtListDto>(`/debts?${params}`, signal);
    },
    // Пока грузится новый фильтр, на экране остаётся прошлый список.
    placeholderData: keepPreviousData,
  });
}

export function useDebt(id: string | null) {
  return useQuery({
    queryKey: debtKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<DebtDetailsDto>(`/debts/${id}`, signal),
    enabled: Boolean(id),
  });
}

/**
 * Погашение. Идентификатор оплаты придумывает клиент: повтор после обрыва
 * связи не проведёт одни и те же деньги дважды.
 */
export function useRepayDebt(debtId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: RepayDebtInput) =>
      api.post<DebtDetailsDto>(`/debts/${debtId}/payments`, input),
    onSuccess: (debt) => {
      queryClient.setQueryData(debtKeys.detail(debt.id), debt);
      void queryClient.invalidateQueries({ queryKey: debtKeys.all });
      // Наличные погашения лежат в ящике — «Должно быть в кассе» растёт.
      void queryClient.invalidateQueries({ queryKey: shiftKeys.all });
    },
  });
}
