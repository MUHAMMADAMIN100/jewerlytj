/**
 * Вкладки нижней панели телефона — в этом порядке.
 *
 * Порядок задал владелец: товары и продажи под левой рукой, касса посередине,
 * заказы с сайта рядом с ней. Остальные разделы — под «Ещё».
 */
export const MOBILE_TABS_ORDER: readonly string[] = ['/products', '/sales', '/', '/orders'];

/**
 * Делит доступные роли разделы между нижней панелью и «Ещё».
 *
 * Главные вкладки идут в порядке MOBILE_TABS_ORDER. Если сверх них остался
 * один раздел, он встаёт пятой вкладкой: прятать единственный пункт под «Ещё»
 * значило бы лишнее нажатие. Если осталось больше (у кассира это «Долги» и
 * «Расход»), они уходят под «Ещё» в том же порядке, что в боковом меню.
 */
export function splitMobileNav<T extends { to: string }>(
  items: readonly T[],
): { tabs: T[]; more: T[] } {
  const tabs = MOBILE_TABS_ORDER.flatMap((to) => items.filter((item) => item.to === to));
  const rest = items.filter((item) => !MOBILE_TABS_ORDER.includes(item.to));

  return rest.length > 1 ? { tabs, more: rest } : { tabs: [...tabs, ...rest], more: [] };
}
