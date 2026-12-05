import type { UserDto } from '@chrono/shared';

/**
 * Хранилище сессии.
 *
 * Профиль сохраняется рядом с токенами намеренно: при старте без связи
 * приложение должно показать кассира и экран PIN, а не выбрасывать на форму
 * входа, где войти всё равно невозможно.
 */

const ACCESS_KEY = 'chrono.accessToken';
const REFRESH_KEY = 'chrono.refreshToken';
const USER_KEY = 'chrono.user';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // В приватном режиме сессия проживёт только до закрытия вкладки.
  }
}

type TokensListener = () => void;
const tokensListeners = new Set<TokensListener>();

/**
 * Сообщает о каждом сохранении новых токенов.
 *
 * Нужен сокету: он подключается с токеном и сам не знает, что HTTP-клиент
 * только что обновил просроченную сессию.
 */
export function onTokensSaved(listener: TokensListener): () => void {
  tokensListeners.add(listener);
  return () => tokensListeners.delete(listener);
}

export const tokenStorage = {
  getAccessToken: (): string | null => read(ACCESS_KEY),
  getRefreshToken: (): string | null => read(REFRESH_KEY),

  getUser(): UserDto | null {
    const raw = read(USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as UserDto;
    } catch {
      return null;
    }
  },

  save(accessToken: string, refreshToken: string, user: UserDto): void {
    write(ACCESS_KEY, accessToken);
    write(REFRESH_KEY, refreshToken);
    write(USER_KEY, JSON.stringify(user));
    for (const listener of tokensListeners) listener();
  },

  /**
   * Забывает токены, но оставляет профиль.
   *
   * После истечения сессии кассир должен увидеть свой PIN-экран, а не пустую
   * форму логина: это разница между тремя секундами и минутой у кассы.
   */
  clearTokensKeepUser(): void {
    write(ACCESS_KEY, null);
    write(REFRESH_KEY, null);
  },

  /** Полный выход: забываются и токены, и профиль. */
  clearAll(): void {
    write(ACCESS_KEY, null);
    write(REFRESH_KEY, null);
    write(USER_KEY, null);
  },
};
