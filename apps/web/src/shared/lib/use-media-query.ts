import { useSyncExternalStore } from 'react';

/**
 * Совпадает ли медиазапрос прямо сейчас.
 *
 * Нужен там, где телефон и компьютер получают разную разметку, а не просто
 * разные стили: спрятанная через CSS копия осталась бы в документе, и
 * программы чтения экрана и тесты находили бы каждый элемент дважды.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
