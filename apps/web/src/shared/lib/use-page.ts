import { useEffect, useMemo, useRef, useState } from 'react';

/** Сколько строк на странице во всех длинных списках. */
export const PAGE_SIZE = 10;

/**
 * Номер страницы, который сбрасывается на первую, когда меняется отбор:
 * новый поиск или фильтр на пятой странице показал бы пустоту.
 *
 * resetKey — строка из всего, что задаёт отбор.
 */
export function usePageNumber(resetKey: string): [number, (page: number) => void] {
  const [page, setPage] = useState(1);
  const previous = useRef(resetKey);

  useEffect(() => {
    if (previous.current !== resetKey) {
      previous.current = resetKey;
      setPage(1);
    }
  }, [resetKey]);

  // В момент смены отбора — сразу первая страница, не дожидаясь эффекта:
  // иначе один кадр запрашивал бы пятую страницу нового поиска.
  return [previous.current === resetKey ? page : 1, setPage];
}

/**
 * Страница уже загруженного списка — для товаров, которые приходят целиком.
 * Если список стал короче (удалили последний товар на странице), номер
 * сдвигается на последнюю существующую страницу.
 */
export function useClientPage<T>(
  items: readonly T[],
  resetKey: string,
  pageSize = PAGE_SIZE,
): { page: number; setPage: (page: number) => void; pageItems: T[]; total: number } {
  const [page, setPage] = usePageNumber(resetKey);
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, pageCount);

  const pageItems = useMemo(
    () => items.slice((current - 1) * pageSize, current * pageSize),
    [items, current, pageSize],
  );

  return { page: current, setPage, pageItems, total: items.length };
}
