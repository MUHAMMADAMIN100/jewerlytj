import { create } from 'zustand';
import type { AuthTokensDto, UserDto } from '@chrono/shared';
import { api } from '@/shared/api/client';
import { tokenStorage } from '@/shared/api/tokens';
import { connectSocket, disconnectSocket } from '@/shared/api/socket';

/**
 * Состояние сессии.
 *
 * Различает три положения: полностью вошёл, известен но заблокирован PIN-ом,
 * и не вошёл вовсе. Среднее нужно, чтобы после истечения токена кассир видел
 * свой PIN, а не пустую форму логина.
 */
export type AuthStatus = 'authenticated' | 'locked' | 'anonymous';

interface AuthState {
  status: AuthStatus;
  user: UserDto | null;
  applyTokens: (tokens: AuthTokensDto) => void;
  login: (login: string, password: string) => Promise<void>;
  loginWithPin: (userId: string, pin: string) => Promise<void>;
  logout: (options?: { forgetUser?: boolean }) => Promise<void>;
  lock: () => void;
  refreshProfile: () => Promise<void>;
}

function initialState(): { status: AuthStatus; user: UserDto | null } {
  const user = tokenStorage.getUser();
  const token = tokenStorage.getAccessToken();

  if (user && token) return { status: 'authenticated', user };
  // Профиль без токена означает, что войти можно быстро — по PIN.
  if (user?.hasPin) return { status: 'locked', user };
  return { status: 'anonymous', user: null };
}

export const useAuthStore = create<AuthState>((set, get) => ({
  ...initialState(),

  applyTokens: (tokens) => {
    tokenStorage.save(tokens.accessToken, tokens.refreshToken, tokens.user);
    set({ status: 'authenticated', user: tokens.user });
    connectSocket();
  },

  login: async (login, password) => {
    const tokens = await api.post<AuthTokensDto>('/auth/login', { login, password });
    get().applyTokens(tokens);
  },

  loginWithPin: async (userId, pin) => {
    const tokens = await api.post<AuthTokensDto>('/auth/pin', { userId, pin });
    get().applyTokens(tokens);
  },

  logout: async ({ forgetUser = true } = {}) => {
    const refreshToken = tokenStorage.getRefreshToken();

    if (refreshToken) {
      // Отзыв токена на сервере — дело полезное, но не обязательное: если
      // связи нет, выйти локально кассир должен всё равно.
      await api.post('/auth/logout', { refreshToken }).catch(() => undefined);
    }

    disconnectSocket();

    if (forgetUser) {
      tokenStorage.clearAll();
      set({ status: 'anonymous', user: null });
    } else {
      tokenStorage.clearTokensKeepUser();
      set({ status: 'locked' });
    }
  },

  /** Блокирует экран, не разрывая знакомство с пользователем. */
  lock: () => {
    const { user } = get();
    tokenStorage.clearTokensKeepUser();
    disconnectSocket();
    set({ status: user?.hasPin ? 'locked' : 'anonymous' });
  },

  /**
   * Перечитывает профиль с сервера.
   *
   * Сетевая ошибка здесь намеренно проглатывается: приложение, открытое без
   * связи, не должно выбрасывать кассира на экран входа — войти там всё равно
   * не получится, а корзина будет потеряна.
   */
  refreshProfile: async () => {
    if (get().status !== 'authenticated') return;

    try {
      const user = await api.get<UserDto>('/auth/me');
      const accessToken = tokenStorage.getAccessToken();
      const refreshToken = tokenStorage.getRefreshToken();
      if (accessToken && refreshToken) tokenStorage.save(accessToken, refreshToken, user);
      set({ user });
    } catch {
      // Остаёмся с сохранённым профилем.
    }
  },
}));

/** Владелец видит закупочные цены, прибыль и настройки. */
export function useIsOwner(): boolean {
  return useAuthStore((state) => state.user?.role === 'OWNER');
}
