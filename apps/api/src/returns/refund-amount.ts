import type { Diram } from '@chrono/shared';

/**
 * Сколько денег вернуть за часть позиции.
 *
 * Позиция могла быть продана со скидкой и возвращается частями. Если каждый
 * раз считать долю пропорционально, округления накапливаются, и после возврата
 * всех единиц покупателю отдают на дирам-другой меньше или больше, чем он
 * заплатил.
 *
 * Поэтому закрывающий возврат отдаёт весь остаток суммы позиции, а не свою
 * долю: сумма всех возвратов по позиции всегда равна её стоимости.
 */
export function calculateRefundAmount(params: {
  /** Стоимость позиции в чеке, уже с учётом всех скидок. */
  lineTotal: Diram;
  /** Сколько единиц было продано. */
  soldQuantity: number;
  /** Сколько единиц уже вернули раньше. */
  returnedQuantity: number;
  /** Сколько денег уже вернули раньше. */
  refundedAmount: Diram;
  /** Сколько единиц возвращают сейчас. */
  quantity: number;
}): Diram {
  const { lineTotal, soldQuantity, returnedQuantity, refundedAmount, quantity } = params;

  const remaining = soldQuantity - returnedQuantity;
  if (quantity >= remaining) {
    return lineTotal - refundedAmount;
  }

  return Math.round((lineTotal * quantity) / soldQuantity);
}
