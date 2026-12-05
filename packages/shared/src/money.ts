/**
 * Денежная арифметика.
 *
 * Единица хранения — дирам (1 сомони = 100 дирам). Все суммы в системе это
 * целые числа дирамов, представленные типом `Diram`. Числа с плавающей точкой
 * в денежных расчётах не используются: 0.1 + 0.2 !== 0.3, и на дистанции
 * рабочего дня это даёт расхождение кассы.
 *
 * Верхняя граница целого числа в JS — 2^53, то есть примерно 90 триллионов
 * сомони. Для ювелирного магазина запаса хватает с избытком.
 */

/** Сумма в дирамах. Всегда целое число. */
export type Diram = number;

/** Дирамов в одном сомони. */
export const DIRAMS_IN_SOMONI = 100;

/** Максимальная сумма, которую принимает система: 21 474 836.47 сомони. */
export const MAX_DIRAM = 2_147_483_647;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

/** Проверяет, что значение пригодно как денежная сумма. */
export function assertDiram(value: number, label = 'Сумма'): asserts value is Diram {
  if (!Number.isInteger(value)) {
    throw new MoneyError(`${label} должна быть целым числом дирамов, получено: ${value}`);
  }
  if (value > MAX_DIRAM || value < -MAX_DIRAM) {
    throw new MoneyError(`${label} выходит за допустимые пределы: ${value}`);
  }
}

/**
 * Делит с округлением половины от нуля (2.5 → 3, −2.5 → −3).
 *
 * Math.round округляет −2.5 до −2, из-за чего возврат со скидкой и продажа со
 * скидкой давали бы разные по модулю суммы. Здесь знак на результат не влияет.
 */
export function divideRounded(numerator: number, denominator: number): number {
  if (denominator === 0) {
    throw new MoneyError('Деление на ноль в денежном расчёте');
  }
  const sign = numerator < 0 !== denominator < 0 ? -1 : 1;
  const quotient = Math.abs(numerator) / Math.abs(denominator);
  return sign * Math.round(quotient);
}

/** Превращает сомони в дирамы: 149.5 → 14950. */
export function somoniToDiram(somoni: number): Diram {
  const result = Math.round(somoni * DIRAMS_IN_SOMONI);
  assertDiram(result);
  return result;
}

/** Превращает дирамы в сомони как дробное число. Только для отображения. */
export function diramToSomoni(diram: Diram): number {
  return diram / DIRAMS_IN_SOMONI;
}

/**
 * Разбирает сумму, введённую пользователем.
 *
 * Принимает и точку, и запятую как разделитель, игнорирует пробелы и символ
 * валюты. Возвращает null, если строку нельзя считать суммой, — вызывающий код
 * сам решает, показать ошибку или промолчать.
 */
export function parseMoney(input: string): Diram | null {
  if (typeof input !== 'string') return null;

  const cleaned = input
    .replace(/\s/g, '')
    .replace(/ /g, '')
    .replace(/с\.?$/i, '')
    .replace(',', '.')
    .trim();

  if (cleaned === '' || cleaned === '.') return null;
  if (!/^-?\d*\.?\d*$/.test(cleaned)) return null;

  const value = Number(cleaned);
  if (!Number.isFinite(value)) return null;

  const diram = Math.round(value * DIRAMS_IN_SOMONI);
  if (Math.abs(diram) > MAX_DIRAM) return null;

  return diram;
}

export interface FormatMoneyOptions {
  /** Дописать « с.» после числа. По умолчанию нет. */
  withCurrency?: boolean;
  /** Разделять тысячи неразрывным пробелом. По умолчанию да. */
  grouping?: boolean;
  /** Показывать дирамы, даже когда они нулевые. По умолчанию да. */
  showDirams?: boolean;
}

/** Форматирует сумму для интерфейса: 14950 → «149.50». */
export function formatMoney(diram: Diram, options: FormatMoneyOptions = {}): string {
  const { withCurrency = false, grouping = true, showDirams = true } = options;

  const negative = diram < 0;
  const absolute = Math.abs(diram);
  const whole = Math.trunc(absolute / DIRAMS_IN_SOMONI);
  const fraction = absolute % DIRAMS_IN_SOMONI;

  let wholeText = String(whole);
  if (grouping) {
    wholeText = wholeText.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }

  let result = wholeText;
  if (showDirams || fraction !== 0) {
    result += '.' + String(fraction).padStart(2, '0');
  }
  if (negative) {
    result = '−' + result;
  }
  if (withCurrency) {
    result += ' с.';
  }

  return result;
}

/**
 * Считает скидку в процентах от суммы.
 *
 * Процент задаётся сотыми долями процента (`basisPoints` / 100), чтобы «12.5 %»
 * не приводил к дробям. 1250 означает 12.5 %.
 */
export function percentOf(amount: Diram, percentBasisPoints: number): Diram {
  if (percentBasisPoints < 0 || percentBasisPoints > 10_000) {
    throw new MoneyError(`Процент вне диапазона 0–100: ${percentBasisPoints / 100}`);
  }
  return divideRounded(amount * percentBasisPoints, 10_000);
}

/**
 * Распределяет скидку на чек между позициями пропорционально их стоимости.
 *
 * Нужно, чтобы прибыль считалась по каждой позиции честно: скидка «100 сомони
 * на весь чек» должна осесть на позициях, а не висеть отдельной строкой.
 *
 * Из-за округления сумма долей может не сойтись с исходной скидкой. Остаток
 * докидывается к позициям с наибольшей стоимостью — так расхождение не
 * превышает одного дирама на позицию и общая сумма всегда точна.
 */
export function distributeDiscount(lineTotals: readonly Diram[], discount: Diram): Diram[] {
  if (lineTotals.length === 0) return [];
  if (discount === 0) return lineTotals.map(() => 0);

  const total = lineTotals.reduce((sum, value) => sum + value, 0);
  if (total <= 0) {
    throw new MoneyError('Нельзя распределить скидку по позициям с нулевой стоимостью');
  }
  if (discount > total) {
    throw new MoneyError('Скидка больше стоимости позиций');
  }

  const shares = lineTotals.map((lineTotal) => divideRounded(lineTotal * discount, total));
  let remainder = discount - shares.reduce((sum, value) => sum + value, 0);

  // Индексы позиций по убыванию стоимости: крупные позиции переносят поправку
  // незаметнее, чем мелкие.
  const order = lineTotals
    .map((value, index) => ({ value, index }))
    .sort((a, b) => b.value - a.value)
    .map((entry) => entry.index);

  let cursor = 0;
  while (remainder !== 0 && order.length > 0) {
    const index = order[cursor % order.length]!;
    const step = remainder > 0 ? 1 : -1;
    const next = shares[index]! + step;

    // Доля не может быть отрицательной или больше самой позиции.
    if (next >= 0 && next <= lineTotals[index]!) {
      shares[index] = next;
      remainder -= step;
    }
    cursor += 1;

    // Защита от зацикливания, если поправку некуда деть.
    if (cursor > order.length * 2 + 8) break;
  }

  return shares;
}

/**
 * Пересчитывает среднюю себестоимость при поступлении товара.
 *
 * Классическая средневзвешенная: стоимость имеющегося запаса плюс стоимость
 * поставки, делённые на новое количество.
 *
 * Отрицательный остаток на складе (продали больше, чем оприходовали) обнуляет
 * вклад старого запаса — иначе себестоимость уехала бы в минус.
 */
export function recalculateAverageCost(
  currentStock: number,
  currentAverageCost: Diram,
  incomingQuantity: number,
  incomingUnitCost: Diram,
): Diram {
  if (incomingQuantity <= 0) {
    throw new MoneyError('Количество прихода должно быть больше нуля');
  }
  assertDiram(incomingUnitCost, 'Закупочная цена');

  const effectiveStock = Math.max(currentStock, 0);
  const existingValue = effectiveStock * currentAverageCost;
  const incomingValue = incomingQuantity * incomingUnitCost;
  const newStock = effectiveStock + incomingQuantity;

  return divideRounded(existingValue + incomingValue, newStock);
}
