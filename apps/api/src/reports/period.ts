/**
 * Границы отчётного периода.
 *
 * Вынесено из сервиса отдельно, потому что это единственное место, где
 * ошибка не видна глазом: отчёт просто покажет не ту выручку, и заметят это
 * в лучшем случае через неделю.
 */

/**
 * Смещение Таджикистана от UTC, в минутах. Перехода на летнее время нет.
 *
 * Сервер на Railway живёт в UTC, поэтому «выручка за сегодня» без явного
 * смещения включала бы пять часов вчерашнего вечера.
 */
export const TZ_OFFSET_MINUTES = 300;

const DAY_MS = 86_400_000;

export interface PeriodRange {
  start: Date;
  end: Date;
}

/** Сегодняшняя местная дата вида 2026-09-19. */
export function localToday(now = new Date()): string {
  return new Date(now.getTime() + TZ_OFFSET_MINUTES * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Превращает пару местных дат в границы запроса в UTC.
 *
 * Верхняя граница — начало следующего дня, а не конец текущего: продажа,
 * пробитая в 23:59:59.500, иначе не попала бы в отчёт.
 */
export function resolvePeriod(from: string, to: string): PeriodRange {
  const offsetMs = TZ_OFFSET_MINUTES * 60 * 1000;

  return {
    start: new Date(new Date(`${from}T00:00:00.000Z`).getTime() - offsetMs),
    end: new Date(new Date(`${to}T00:00:00.000Z`).getTime() - offsetMs + DAY_MS),
  };
}
