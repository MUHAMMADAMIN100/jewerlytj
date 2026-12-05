/** Из чего складываются наличные в ящике смены. */
export interface CashParts {
  openingCash: number;
  /** Наличные по действующим чекам смены. */
  cashSales: number;
  /** Наличные погашения долгов. */
  debtRepaidCash: number;
  returnsTotal: number;
  /** Часть возвратов, погасившая долг по чеку. */
  returnsDebtWrittenOff: number;
  /** Расходы, выданные из ящика. */
  expensesCash: number;
}

/**
 * Сколько наличных должно лежать в ящике.
 *
 * Возврат выдаётся наличными из ящика, поэтому уменьшает ожидаемую сумму
 * независимо от того, чем покупатель платил изначально. Кроме части,
 * которая погасила долг по чеку: её из ящика не выдают. Наличные
 * погашения долгов, наоборот, лежат в ящике, а расход «из кассы» из него
 * уже вынут.
 */
export function expectedCashOf(parts: CashParts): number {
  return (
    parts.openingCash +
    parts.cashSales +
    parts.debtRepaidCash -
    (parts.returnsTotal - parts.returnsDebtWrittenOff) -
    parts.expensesCash
  );
}
