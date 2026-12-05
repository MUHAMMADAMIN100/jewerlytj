import { describe, expect, it } from 'vitest';
import { expectedCashOf, type CashParts } from './expected-cash';

const empty: CashParts = {
  openingCash: 0,
  cashSales: 0,
  debtRepaidCash: 0,
  returnsTotal: 0,
  returnsDebtWrittenOff: 0,
  expensesCash: 0,
};

describe('expectedCashOf', () => {
  it('складывает размен, наличные продажи и наличные погашения долгов', () => {
    expect(
      expectedCashOf({ ...empty, openingCash: 10_000, cashSales: 50_000, debtRepaidCash: 5_000 }),
    ).toBe(65_000);
  });

  it('вычитает возврат, кроме части, погасившей долг по чеку', () => {
    expect(
      expectedCashOf({
        ...empty,
        openingCash: 10_000,
        cashSales: 50_000,
        returnsTotal: 20_000,
        returnsDebtWrittenOff: 15_000,
      }),
    ).toBe(55_000);
  });

  it('вычитает расходы из кассы', () => {
    expect(
      expectedCashOf({ ...empty, openingCash: 10_000, cashSales: 50_000, expensesCash: 12_500 }),
    ).toBe(47_500);
  });
});
