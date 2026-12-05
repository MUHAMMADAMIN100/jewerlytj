import { create } from 'zustand';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'chrono.theme';

function readStoredTheme(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Хранилище недоступно — тема берётся из системной настройки.
  }

  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  // Цвет строки состояния на телефоне должен совпадать с фоном шапки, иначе
  // в установленном приложении сверху остаётся чужеродная полоса.
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#050a17' : '#f8f4ec');
}

interface ThemeState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggle: () => void;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: 'dark',
  setTheme: (theme) => {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Тема не переживёт перезапуск, но сейчас применится.
    }
    applyTheme(theme);
    set({ theme });
  },
  toggle: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),
}));

/** Применяет сохранённую тему до первой отрисовки, чтобы не было вспышки. */
export function initTheme(): void {
  const theme = readStoredTheme();
  applyTheme(theme);
  useThemeStore.setState({ theme });
}
