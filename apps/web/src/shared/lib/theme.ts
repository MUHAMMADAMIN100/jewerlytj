/**
 * Оформление одно — светлая «витрина»: тёмной темы у jewelry.tj нет.
 *
 * Здесь только уборка за прежними версиями: у кого в браузере осталась
 * сохранённая тёмная тема, тот её больше не увидит.
 */

/** Ключ, под которым прежние версии хранили выбранную тему. */
const LEGACY_STORAGE_KEY = 'chrono.theme';

/** Цвет строки состояния телефона — фон витрины, слоновая кость. */
export const THEME_COLOR = '#f8f4ec';

export function initTheme(): void {
  document.documentElement.classList.remove('dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR);
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Хранилище недоступно — убирать нечего.
  }
}
