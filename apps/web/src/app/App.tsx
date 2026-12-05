import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { RouterProvider } from 'react-router-dom';
import { NetworkError, onSessionExpired } from '@/shared/api/client';
import { ToastViewport } from '@/shared/ui';
import { useAuthStore } from '@/entities/auth/model';
import { router } from './router';

/**
 * Настройки кэша.
 *
 * Повторяется только то, что не дошло до сервера: обрыв связи стоит
 * повторить, а ответ сервера — отказ в правах, несуществующий ресурс, даже
 * его сбой — повтор не исправит, лишние попытки лишь задерживают сообщение.
 */
function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (failureCount, error) => error instanceof NetworkError && failureCount < 2,
        staleTime: 30_000,
        // Возврат на вкладку не должен обрушивать шквал запросов: свежесть
        // данных обеспечивает сокет.
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
      },
      mutations: { retry: false },
    },
  });
}

export function App() {
  const [queryClient] = useState(createQueryClient);
  const lock = useAuthStore((state) => state.lock);
  const refreshProfile = useAuthStore((state) => state.refreshProfile);

  useEffect(() => {
    // Сервер подтвердил, что сессия недействительна — блокируем экран, но
    // помним кассира, чтобы он вернулся по PIN.
    return onSessionExpired(() => {
      queryClient.clear();
      lock();
    });
  }, [queryClient, lock]);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <ToastViewport />
    </QueryClientProvider>
  );
}
