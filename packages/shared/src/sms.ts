import { formatMoney, type Diram } from './money.js';

/**
 * Смс-чек покупателю.
 *
 * Номер и текст собираются здесь, одинаково на кассе и на сервере: касса
 * показывает, куда уйдёт смс, а сервер отправляет ровно это.
 */

/** Язык смс: кассир выбирает его для каждого покупателя. */
export type SmsLanguage = 'ru' | 'tj';

/** Код страны: payom доставляет смс только на номера Таджикистана. */
const TJ_CODE = '992';

/**
 * Мобильный номер Таджикистана в виде +992XXXXXXXXX или null.
 *
 * Кассир набирает номер как привык: «90 123 45 67», «+992 901234567»,
 * «992-90-123-45-67». Подходят девять цифр без кода или двенадцать с кодом.
 */
export function normalizeTjPhone(value: string): string | null {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 9) return `+${TJ_CODE}${digits}`;
  if (digits.length === 12 && digits.startsWith(TJ_CODE)) return `+${digits}`;
  return null;
}

/** «+992 90 123 45 67» — как номер читают вслух. Чужой формат — как есть. */
export function formatTjPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length !== 12 || !digits.startsWith(TJ_CODE)) return phone;
  return `+992 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8, 10)} ${digits.slice(10)}`;
}

/**
 * Название магазина в начале смс: «Магазин jewelry.tj», «Мағозаи jewelry.tj».
 *
 * Если владелец уже назвал магазин «Магазин …», слово не повторяется.
 */
function storeTitle(storeName: string, lang: SmsLanguage): string {
  const name = storeName.trim() || 'jewelry.tj';
  if (/^(магазин|мағоза)/i.test(name)) return name;
  return lang === 'tj' ? `Мағозаи ${name}` : `Магазин ${name}`;
}

/** Сумма для смс: обычные пробелы между разрядами, без неразрывных. */
function smsMoney(value: Diram): string {
  return formatMoney(value).replace(/\s/g, ' ');
}

/**
 * Короткий смс-чек: номер, сумма и благодарность. Помещается в одну смс
 * (70 знаков кириллицы) при обычных суммах.
 */
export function buildSmsReceiptText(parts: {
  storeName: string;
  number: number;
  total: Diram;
  lang: SmsLanguage;
}): string {
  const store = storeTitle(parts.storeName, parts.lang);
  const money = smsMoney(parts.total);
  return parts.lang === 'tj'
    ? `${store}: чеки №${parts.number} ба маблағи ${money} с. Ташаккур барои харид!`
    : `${store}: чек №${parts.number} на ${money} с. Спасибо за покупку!`;
}

/** Пробная смс из настроек: владелец проверяет, что всё подключено. */
export function buildSmsTestText(storeName: string, lang: SmsLanguage): string {
  const store = storeTitle(storeName, lang);
  return lang === 'tj'
    ? `${store}: санҷиши смс-чек. Ҳамааш кор мекунад!`
    : `${store}: проверка смс-чеков. Всё работает!`;
}
