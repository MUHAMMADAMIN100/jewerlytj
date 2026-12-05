import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ExpenseCategoryCode,
  ExpenseCategoryDto,
  ExpenseCategoryInput,
  ExpenseDto,
  ExpenseInput,
  ExpenseListDto,
  ExpenseStatus,
  ExpenseUpdateInput,
} from '@chrono/shared';
import { api } from '@/shared/api/client';
import type { TranslationKey } from '@/shared/lib/i18n';
import { PAGE_SIZE } from '@/shared/lib/use-page';
import { shiftKeys } from '@/entities/shift/api';

/** Период списка — местные даты включительно. */
export interface ExpensePeriod {
  from: string;
  to: string;
}

export const expenseKeys = {
  all: ['expenses'] as const,
  list: (status: ExpenseStatus, period: ExpensePeriod, page: number) =>
    ['expenses', 'list', status, period.from, period.to, page] as const,
  categories: ['expense-categories'] as const,
};

/** Страница расходов вкладки за период, сумма за период и счётчики вкладок. */
export function useExpenses(status: ExpenseStatus, period: ExpensePeriod, page: number) {
  return useQuery({
    queryKey: expenseKeys.list(status, period, page),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({
        status,
        from: period.from,
        to: period.to,
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      return api.get<ExpenseListDto>(`/expenses?${params}`, signal);
    },
    // Пока грузится другой период или страница, на экране остаётся прежняя.
    placeholderData: keepPreviousData,
  });
}

export function useExpenseCategories() {
  return useQuery({
    queryKey: expenseKeys.categories,
    queryFn: ({ signal }) => api.get<ExpenseCategoryDto[]>('/expense-categories', signal),
  });
}

/**
 * Расход из кассы меняет «Должно быть в кассе», любой расход — отчёты,
 * поэтому после записи перечитываются и смена, и отчёты.
 */
function useExpenseWrite<TInput>(write: (input: TInput) => Promise<ExpenseDto>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: expenseKeys.all });
      void queryClient.invalidateQueries({ queryKey: shiftKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
  });
}

export function useCreateExpense() {
  return useExpenseWrite((input: ExpenseInput) => api.post<ExpenseDto>('/expenses', input));
}

export function useUpdateExpense() {
  return useExpenseWrite(({ id, input }: { id: string; input: ExpenseUpdateInput }) =>
    api.put<ExpenseDto>(`/expenses/${id}`, input),
  );
}

/** Удаление владельцем: расход уходит на вкладку «Удалённые». */
export function useDeleteExpense() {
  return useExpenseWrite((id: string) => api.delete<ExpenseDto>(`/expenses/${id}`));
}

/** Своя статья владельца. Сразу встаёт в список, чтобы её можно было выбрать. */
export function useCreateExpenseCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ExpenseCategoryInput) =>
      api.post<ExpenseCategoryDto>('/expense-categories', input),
    onSuccess: (category) => {
      // Перед «Прочим», как на сервере; точный порядок принесёт перечитывание.
      queryClient.setQueryData<ExpenseCategoryDto[]>(expenseKeys.categories, (list) => {
        if (!list) return list;
        const other = list.findIndex((item) => item.code === 'OTHER');
        return other === -1
          ? [...list, category]
          : [...list.slice(0, other), category, ...list.slice(other)];
      });
      void queryClient.invalidateQueries({ queryKey: expenseKeys.categories });
    },
  });
}

const CATEGORY_LABELS: Record<ExpenseCategoryCode, TranslationKey> = {
  RENT: 'expenseCatRent',
  SALARY: 'expenseCatSalary',
  UTILITIES: 'expenseCatUtilities',
  DELIVERY: 'expenseCatDelivery',
  ADS: 'expenseCatAds',
  HOUSEHOLD: 'expenseCatHousehold',
  OTHER: 'expenseCatOther',
};

/**
 * Название статьи на языке интерфейса. Готовые переводятся по коду, своя
 * статья владельца звучит так, как он её назвал.
 */
export function categoryLabel(
  category: { code: ExpenseCategoryCode | null; name: string },
  t: (key: TranslationKey) => string,
): string {
  return category.code ? t(CATEGORY_LABELS[category.code]) : category.name;
}
