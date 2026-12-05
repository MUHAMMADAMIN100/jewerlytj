import { describe, expect, it } from 'vitest';
import { MoneyError } from './money.js';
import { calculateChange, calculateSaleTotals, type SaleLineInput } from './sale-calculation.js';

const line = (overrides: Partial<SaleLineInput> = {}): SaleLineInput => ({
  productId: '11111111-1111-1111-1111-111111111111',
  quantity: 1,
  unitPrice: 10000,
  discount: 0,
  ...overrides,
});

describe('calculateSaleTotals', () => {
  it('считает простой чек без скидок', () => {
    const totals = calculateSaleTotals([line({ quantity: 2, unitPrice: 5000 })]);
    expect(totals.subtotal).toBe(10000);
    expect(totals.discountTotal).toBe(0);
    expect(totals.total).toBe(10000);
  });

  it('вычитает скидку на позицию', () => {
    const totals = calculateSaleTotals([line({ unitPrice: 10000, discount: 1500 })]);
    expect(totals.itemDiscountTotal).toBe(1500);
    expect(totals.total).toBe(8500);
  });

  it('раскладывает скидку на чек по позициям', () => {
    const totals = calculateSaleTotals(
      [line({ productId: 'a', unitPrice: 6000 }), line({ productId: 'b', unitPrice: 4000 })],
      1000,
    );
    expect(totals.lines[0]!.orderDiscountShare).toBe(600);
    expect(totals.lines[1]!.orderDiscountShare).toBe(400);
    expect(totals.total).toBe(9000);
  });

  it('сумма позиций всегда сходится с итогом чека', () => {
    const totals = calculateSaleTotals(
      [
        line({ productId: 'a', unitPrice: 3333, quantity: 3 }),
        line({ productId: 'b', unitPrice: 777, quantity: 7 }),
        line({ productId: 'c', unitPrice: 12345, discount: 45 }),
      ],
      2222,
    );
    const sumOfLines = totals.lines.reduce((sum, item) => sum + item.netTotal, 0);
    expect(sumOfLines).toBe(totals.total);
  });

  it('накладывает скидку на чек уже поверх позиционных скидок', () => {
    // 10000 минус 2000 на позицию = 8000, минус 1000 на чек = 7000.
    const totals = calculateSaleTotals([line({ unitPrice: 10000, discount: 2000 })], 1000);
    expect(totals.total).toBe(7000);
  });

  it('считает прибыль, когда известна себестоимость', () => {
    const totals = calculateSaleTotals([
      line({ quantity: 2, unitPrice: 10000, unitCost: 6000 }),
    ]);
    expect(totals.profit).toBe(8000);
  });

  it('уменьшает прибыль на скидку', () => {
    const totals = calculateSaleTotals([line({ unitPrice: 10000, unitCost: 6000 })], 1000);
    expect(totals.profit).toBe(3000);
  });

  it('не выдумывает прибыль, если себестоимость не передали', () => {
    const totals = calculateSaleTotals([line({ unitPrice: 10000 })]);
    expect(totals.profit).toBeUndefined();
  });

  it('позволяет уценить чек в ноль', () => {
    const totals = calculateSaleTotals([line({ unitPrice: 10000 })], 10000);
    expect(totals.total).toBe(0);
  });

  it('не принимает пустой чек', () => {
    expect(() => calculateSaleTotals([])).toThrow(MoneyError);
  });

  it('не принимает скидку больше суммы чека', () => {
    expect(() => calculateSaleTotals([line({ unitPrice: 10000 })], 10001)).toThrow(MoneyError);
  });

  it('не принимает скидку на позицию больше её стоимости', () => {
    expect(() => calculateSaleTotals([line({ unitPrice: 1000, discount: 1001 })])).toThrow(
      MoneyError,
    );
  });

  it('не принимает нулевое количество', () => {
    expect(() => calculateSaleTotals([line({ quantity: 0 })])).toThrow(MoneyError);
  });
});

describe('calculateChange', () => {
  it('считает сдачу с наличной части', () => {
    expect(calculateChange(14950, 20000)).toBe(5050);
  });

  it('даёт ноль при точной сумме', () => {
    expect(calculateChange(14950, 14950)).toBe(0);
  });

  it('не допускает недоплату', () => {
    expect(() => calculateChange(14950, 10000)).toThrow(MoneyError);
  });
});
