import { Skeleton } from '@/shared/ui';

/**
 * Заглушка на время загрузки страницы.
 *
 * Повторяет крупную сетку будущего экрана, а не крутит спиннер: страница
 * появляется без рывка, и кассир не успевает заметить переход.
 */
export function RouteFallback() {
  return (
    <div className="flex flex-col gap-4 p-4" aria-busy="true" aria-label="Загрузка">
      <Skeleton className="h-12 w-full" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-24 w-full" />
        ))}
      </div>
    </div>
  );
}
