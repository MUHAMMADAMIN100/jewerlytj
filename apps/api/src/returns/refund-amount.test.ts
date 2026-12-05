import { describe, expect, it } from 'vitest';
import { calculateRefundAmount } from './refund-amount';

describe('calculateRefundAmount', () => {
  it('возвращает всю сумму, когда возвращают всю позицию', () => {
    const amount = calculateRefundAmount({
      lineTotal: 10000,
      soldQuantity: 2,
      returnedQuantity: 0,
      refundedAmount: 0,
      quantity: 2,
    });
    expect(amount).toBe(10000);
  });

  it('делит сумму пропорционально при частичном возврате', () => {
    const amount = calculateRefundAmount({
      lineTotal: 10000,
      soldQuantity: 2,
      returnedQuantity: 0,
      refundedAmount: 0,
      quantity: 1,
    });
    expect(amount).toBe(5000);
  });

  it('последний возврат закрывает позицию ровно в её стоимость', () => {
    // Позиция 100.00 за три штуки делится на три без остатка только в
    // сомони: 3333 + 3333 + остаток.
    const lineTotal = 9999;
    const soldQuantity = 3;

    const first = calculateRefundAmount({
      lineTotal,
      soldQuantity,
      returnedQuantity: 0,
      refundedAmount: 0,
      quantity: 1,
    });

    const second = calculateRefundAmount({
      lineTotal,
      soldQuantity,
      returnedQuantity: 1,
      refundedAmount: first,
      quantity: 1,
    });

    const third = calculateRefundAmount({
      lineTotal,
      soldQuantity,
      returnedQuantity: 2,
      refundedAmount: first + second,
      quantity: 1,
    });

    expect(first + second + third).toBe(lineTotal);
  });

  it('не теряет дирамы на любом делении позиции', () => {
    for (const lineTotal of [1, 7, 99, 3333, 10001, 123457]) {
      for (const soldQuantity of [2, 3, 6, 7, 11]) {
        let refunded = 0;
        for (let returned = 0; returned < soldQuantity; returned += 1) {
          refunded += calculateRefundAmount({
            lineTotal,
            soldQuantity,
            returnedQuantity: returned,
            refundedAmount: refunded,
            quantity: 1,
          });
        }
        expect(refunded).toBe(lineTotal);
      }
    }
  });

  it('возврат остатка разом тоже закрывает позицию точно', () => {
    const lineTotal = 9999;
    const first = calculateRefundAmount({
      lineTotal,
      soldQuantity: 4,
      returnedQuantity: 0,
      refundedAmount: 0,
      quantity: 1,
    });

    const rest = calculateRefundAmount({
      lineTotal,
      soldQuantity: 4,
      returnedQuantity: 1,
      refundedAmount: first,
      quantity: 3,
    });

    expect(first + rest).toBe(lineTotal);
  });

  it('не возвращает отрицательную сумму при бесплатной позиции', () => {
    const amount = calculateRefundAmount({
      lineTotal: 0,
      soldQuantity: 2,
      returnedQuantity: 0,
      refundedAmount: 0,
      quantity: 1,
    });
    expect(amount).toBe(0);
  });
});
