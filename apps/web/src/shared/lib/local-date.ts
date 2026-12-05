/**
 * Местная дата магазина.
 *
 * Дата берётся по Душанбе (UTC+5), а не по часовому поясу устройства: кассир
 * и владелец должны видеть один и тот же «сегодня» независимо от того, где
 * открыт экран. Перехода на летнее время в Таджикистане нет.
 */
export function localDate(offsetDays = 0): string {
  const shifted = new Date(Date.now() + 5 * 3600_000 + offsetDays * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

/** «2026-09-29» → «29.09.2026». Без Date: у местной даты нет часового пояса. */
export function formatLocalDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}.${month}.${year}`;
}
