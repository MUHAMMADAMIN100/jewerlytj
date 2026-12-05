/**
 * Штрихкоды EAN-13.
 *
 * Товару без заводского кода система выдаёт собственный. Диапазон префиксов
 * 200–299 международно зарезервирован под внутренние коды торговой точки, то
 * есть сгенерированный нами код никогда не совпадёт с чужим заводским.
 *
 * Формат: 200 + девять цифр порядкового номера + контрольная цифра.
 */

/** Префикс внутренних кодов магазина. */
export const INTERNAL_BARCODE_PREFIX = '200';

/** Максимальный порядковый номер внутреннего кода. */
export const MAX_INTERNAL_SEQUENCE = 999_999_999;

export class BarcodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BarcodeError';
  }
}

/**
 * Считает контрольную цифру EAN-13 по первым двенадцати.
 *
 * Цифры на чётных позициях (считая с единицы) весят втрое больше нечётных,
 * сумма дополняется до ближайшего десятка.
 */
export function calculateEan13CheckDigit(twelveDigits: string): number {
  if (!/^\d{12}$/.test(twelveDigits)) {
    throw new BarcodeError(`Ожидались 12 цифр, получено: «${twelveDigits}»`);
  }

  let sum = 0;
  for (let index = 0; index < 12; index += 1) {
    const digit = twelveDigits.charCodeAt(index) - 48;
    sum += index % 2 === 0 ? digit : digit * 3;
  }

  return (10 - (sum % 10)) % 10;
}

/** Проверяет, что строка — корректный EAN-13 с верной контрольной цифрой. */
export function isValidEan13(barcode: string): boolean {
  if (!/^\d{13}$/.test(barcode)) return false;
  const expected = calculateEan13CheckDigit(barcode.slice(0, 12));
  return expected === barcode.charCodeAt(12) - 48;
}

/** Собирает внутренний штрихкод магазина по порядковому номеру. */
export function generateInternalBarcode(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > MAX_INTERNAL_SEQUENCE) {
    throw new BarcodeError(`Порядковый номер вне диапазона 0–${MAX_INTERNAL_SEQUENCE}: ${sequence}`);
  }

  const body = INTERNAL_BARCODE_PREFIX + String(sequence).padStart(9, '0');
  return body + String(calculateEan13CheckDigit(body));
}

/** Отличает наш собственный код от заводского. */
export function isInternalBarcode(barcode: string): boolean {
  return isValidEan13(barcode) && barcode.startsWith(INTERNAL_BARCODE_PREFIX);
}

/**
 * Приводит код от сканера к виду, пригодному для поиска в базе.
 *
 * Сканеры возвращают лишние пробелы и переводы строки, а коды UPC-A (двенадцать
 * цифр, американские товары) физически совпадают с EAN-13, у которого спереди
 * ноль. Без этого приведения один и тот же товар не находился бы при
 * сканировании разными устройствами.
 */
export function normalizeScannedBarcode(raw: string): string {
  const trimmed = raw.trim().replace(/[\r\n\t]/g, '');

  if (/^\d{12}$/.test(trimmed)) {
    const asEan13 = '0' + trimmed;
    if (isValidEan13(asEan13)) return asEan13;
  }

  return trimmed;
}
