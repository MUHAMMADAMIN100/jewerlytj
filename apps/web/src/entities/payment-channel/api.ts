import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  PaymentChannelDto,
  PaymentChannelInput,
  UpdatePaymentChannelInput,
} from '@chrono/shared';
import { api } from '@/shared/api/client';

export const paymentChannelKeys = { all: ['payment-channels'] as const };

/**
 * Справочник безналичных способов оплаты.
 *
 * Держится в кэше бессрочно: изменения приходят по сокету целым списком, и
 * касса видит новый банк сразу, без перезагрузки.
 */
export function usePaymentChannels() {
  return useQuery({
    queryKey: paymentChannelKeys.all,
    queryFn: ({ signal }) => api.get<PaymentChannelDto[]>('/payment-channels', signal),
    staleTime: Infinity,
  });
}

/** Способы, которые показываются на кассе. */
export function useActivePaymentChannels() {
  const query = usePaymentChannels();
  return { ...query, data: query.data?.filter((channel) => channel.active) };
}

/** Все изменения отвечают полным списком — его и кладём в кэш. */
function useChannelsMutation<TInput>(request: (input: TInput) => Promise<PaymentChannelDto[]>) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: request,
    onSuccess: (channels) => queryClient.setQueryData(paymentChannelKeys.all, channels),
  });
}

export function useCreatePaymentChannel() {
  return useChannelsMutation((input: PaymentChannelInput) =>
    api.post<PaymentChannelDto[]>('/payment-channels', input),
  );
}

export function useUpdatePaymentChannel() {
  return useChannelsMutation(({ id, input }: { id: string; input: UpdatePaymentChannelInput }) =>
    api.patch<PaymentChannelDto[]>(`/payment-channels/${id}`, input),
  );
}

export function useDeletePaymentChannel() {
  return useChannelsMutation((id: string) =>
    api.delete<PaymentChannelDto[]>(`/payment-channels/${id}`),
  );
}
