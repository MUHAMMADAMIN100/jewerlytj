import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CloseShiftInput, OpenShiftInput, ShiftDto } from '@chrono/shared';
import { api } from '@/shared/api/client';

export const shiftKeys = {
  all: ['shifts'] as const,
  current: ['shifts', 'current'] as const,
  list: ['shifts', 'list'] as const,
};

/**
 * Текущая смена кассира.
 *
 * Запрашивается на каждом экране, поэтому ответ кэшируется бессрочно —
 * изменения приходят сокетом. Повторные попытки отключены: «смены нет» это
 * нормальный ответ, а не сбой.
 */
export function useCurrentShift() {
  return useQuery({
    queryKey: shiftKeys.current,
    queryFn: ({ signal }) => api.get<ShiftDto | null>('/shifts/current', signal),
    staleTime: Infinity,
  });
}

export function useShiftHistory() {
  return useQuery({
    queryKey: shiftKeys.list,
    queryFn: ({ signal }) => api.get<ShiftDto[]>('/shifts', signal),
  });
}

export function useOpenShift() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: OpenShiftInput) => api.post<ShiftDto>('/shifts/open', input),
    onSuccess: (shift) => {
      queryClient.setQueryData(shiftKeys.current, shift);
      void queryClient.invalidateQueries({ queryKey: shiftKeys.list });
    },
  });
}

export function useCloseShift() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CloseShiftInput) => api.post<ShiftDto>('/shifts/close', input),
    onSuccess: () => {
      queryClient.setQueryData(shiftKeys.current, null);
      void queryClient.invalidateQueries({ queryKey: shiftKeys.list });
    },
  });
}
