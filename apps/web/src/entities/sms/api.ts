import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  SettingsDto,
  SmsMessageDto,
  SmsStatusDto,
  SmsTestInput,
  UpdateSmsSettingsInput,
} from '@chrono/shared';
import { api } from '@/shared/api/client';
import { settingsKeys } from '@/entities/settings/api';

export const smsKeys = { status: ['sms', 'status'] as const };

/** Подключение payom: баланс, одобренные имена, последние смс. */
export function useSmsStatus() {
  return useQuery({
    queryKey: smsKeys.status,
    queryFn: ({ signal }) => api.get<SmsStatusDto>('/sms/status', signal),
  });
}

export function useUpdateSmsSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateSmsSettingsInput) => api.put<SmsStatusDto>('/sms/settings', input),
    onSuccess: (status) => {
      queryClient.setQueryData(smsKeys.status, status);
      // Готовность смс видна кассе через настройки: поле телефона в окне оплаты.
      queryClient.setQueryData<SettingsDto>(settingsKeys.all, (settings) =>
        settings
          ? {
              ...settings,
              smsReady: status.configured && status.enabled && Boolean(status.senderName),
            }
          : settings,
      );
    },
  });
}

export function useSendTestSms() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SmsTestInput) => api.post<SmsMessageDto>('/sms/test', input),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: smsKeys.status }),
  });
}
