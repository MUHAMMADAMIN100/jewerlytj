import { distributeDiscount, MoneyError, type Diram } from './money.js';

/**
 * Расчёт чека.
 *
 * Клиент считает этим же кодом, чтобы показать сумму мгновенно, а сервер —
 * чтобы записать в базу проверенные цифры. Общая реализация гарантирует, что
 * покупателю не назовут одну сумму, а спишут другую.
 */

export interface SaleLineInput {
  productId: string;
  quantity: number;
  unitPrice: Diram;
  /** Скидка на позицию целиком, а не за единицу. */
  discount: Diram;
  /** Себестоимость единицы. На клиенте её нет — прибыль тогда не считается. */
  unitCost?: Diram;
}

export interface SaleLineResult extends SaleLineInput {
  /** Цена × количество, до всех скидок. */
  grossTotal: Diram;
  /** Доля скидки на чек, осевшая на этой позиции. */
  orderDiscountShare: Diram;
  /** Скидка на позицию плюс доля скидки на чек. */
  totalDiscount: Diram;
  /** Сколько покупатель платит за эту позицию. */
  netTotal: Diram;
  profit?: Diram;
}

export interface SaleTotals {
  lines: SaleLineResult[];
  /** Сумма позиций до скидок. */
  subtotal: Diram;
  /** Сумма скидок на отдельные позиции. */
  itemDiscountTotal: Diram;
  /** Скидка, заданная на весь чек. */
  orderDiscount: Diram;
  /** Все скидки вместе. */
  discountTotal: Diram;
  /** Итог к оплате. */
  total: Diram;
  /** Прибыль. Отсутствует, если хотя бы у одной позиции нет себестоимости. */
  profit?: Diram;
}

/**
 * Считает итоги чека.
 *
 * Порядок важен: сначала скидки на позиции, потом скидка на чек — и она
 * распределяется по уже уценённым позициям. Если распределять по исходным
 * ценам, сумма долей разошлась бы с итогом чека.
 */
export function calculateSaleTotals(
  lines: readonly SaleLineInput[],
  orderDiscount: Diram = 0,
): SaleTotals {
  if (lines.length === 0) {
    throw new MoneyError('Чек не может быть пустым');
  }

  const gross: Diram[] = [];
  const afterItemDiscount: Diram[] = [];

  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1) {
      throw new MoneyError(`Некорректное количество в позиции ${line.productId}`);
    }
    const lineGross = line.unitPrice * line.quantity;
    if (line.discount < 0) {
      throw new MoneyError(`Отрицательная скидка в позиции ${line.productId}`);
    }
    if (line.discount > lineGross) {
      throw new MoneyError(`Скидка больше стоимости позиции ${line.productId}`);
    }
    gross.push(lineGross);
    afterItemDiscount.push(lineGross - line.discount);
  }

  const subtotal = gross.reduce((sum, value) => sum + value, 0);
  const itemDiscountTotal = lines.reduce((sum, line) => sum + line.discount, 0);
  const subtotalAfterItems = subtotal - itemDiscountTotal;

  if (orderDiscount < 0) {
    throw new MoneyError('Отрицательная скидка на чек');
  }
  if (orderDiscount > subtotalAfterItems) {
    throw new MoneyError('Скидка на чек больше суммы чека');
  }

  // Когда позиции уже уценены в ноль, распределять нечего и не на что делить.
  const shares =
    orderDiscount === 0 || subtotalAfterItems === 0
      ? afterItemDiscount.map(() => 0)
      : distributeDiscount(afterItemDiscount, orderDiscount);

  let profitTotal = 0;
  let profitKnown = true;

  const results: SaleLineResult[] = lines.map((line, index) => {
    const grossTotal = gross[index]!;
    const orderDiscountShare = shares[index]!;
    const totalDiscount = line.discount + orderDiscountShare;
    const netTotal = grossTotal - totalDiscount;

    let profit: Diram | undefined;
    if (line.unitCost === undefined) {
      profitKnown = false;
    } else {
      profit = netTotal - line.unitCost * line.quantity;
      profitTotal += profit;
    }

    return {
      ...line,
      grossTotal,
      orderDiscountShare,
      totalDiscount,
      netTotal,
      ...(profit === undefined ? {} : { profit }),
    };
  });

  const total = subtotalAfterItems - orderDiscount;

  return {
    lines: results,
    subtotal,
    itemDiscountTotal,
    orderDiscount,
    discountTotal: itemDiscountTotal + orderDiscount,
    total,
    ...(profitKnown ? { profit: profitTotal } : {}),
  };
}

/**
 * Считает сдачу.
 *
 * Сдача считается только от наличной части оплаты. При смешанной оплате
 * покупатель может дать крупную купюру на наличную долю, и сдача берётся
 * именно с неё, а не с итога чека.
 */
export function calculateChange(cashDue: Diram, cashReceived: Diram): Diram {
  if (cashReceived < cashDue) {
    throw new MoneyError('Полученных наличных меньше, чем нужно оплатить');
  }
  return cashReceived - cashDue;
}
