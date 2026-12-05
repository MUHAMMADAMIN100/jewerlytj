import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { SaleDto, ShiftDto } from '@chrono/shared';
import {
  ACCOUNTS,
  CASHIER_STATE,
  OWNER_STATE,
  ensureShiftOpen,
  ensureStock,
  ownerApi,
} from './helpers';

/**
 * Удаление чека из истории продаж: только владелец, с подтверждением; товар
 * возвращается на склад, сумма уходит из смены, чек остаётся с пометкой.
 * Чек с возвратом удалить нельзя — кнопка объясняет почему.
 */

const PRODUCT = 'Casio F-91W-1 классика';

type ProductRow = { id: string; nameRu: string; price: number; stock: number };

async function product(): Promise<ProductRow> {
  const rows = await ownerApi<ProductRow[]>(`/products?search=${encodeURIComponent(PRODUCT)}`);
  const found = rows.find((row) => row.nameRu === PRODUCT);
  if (!found) throw new Error(`Товар «${PRODUCT}» не найден`);
  return found;
}

/** Продажа от имени владельца: одна штука за наличные. */
async function sell(): Promise<SaleDto> {
  const { id, price } = await product();
  return ownerApi<SaleDto>('/sales', {
    method: 'POST',
    body: {
      id: randomUUID(),
      items: [{ productId: id, quantity: 1, unitPrice: price, discount: 0 }],
      orderDiscount: 0,
      payments: [{ method: 'CASH', amount: price }],
    },
  });
}

/**
 * Строка чека в истории. Поиск ищет точный номер, поэтому после него в
 * списке остаётся ровно одна строка — её и ждём (пока идёт поиск, на экране
 * ещё прежний длинный список).
 */
async function openHistoryRow(page: Page, number: number) {
  await page.goto('/sales');
  await page.getByTestId('sale-row').first().waitFor();
  await page.getByRole('textbox', { name: 'Найти по номеру чека' }).fill(String(number));
  const row = page.getByTestId('sale-row');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(`Чек № ${number}`);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  return row;
}

/** Окно чека — точно по названию: «Удалить чек № N?» тоже содержит «чек № N». */
function receiptDialog(page: Page, number: number) {
  return page.getByRole('dialog', { name: `Чек № ${number}`, exact: true });
}

test.describe('Удаление чека — владелец', () => {
  test.use({ storageState: OWNER_STATE });
  test.beforeEach(() => ensureStock(PRODUCT));

  test('удаление из строки истории: подтверждение, склад и смена как до продажи', async ({
    page,
  }) => {
    await ensureShiftOpen(page);
    const before = await ownerApi<ShiftDto>('/shifts/current');
    const sale = await sell();
    const stockAfterSale = (await product()).stock;

    const row = await openHistoryRow(page, sale.number);
    await row.getByRole('button', { name: `Удалить чек № ${sale.number}` }).click();

    // Окно подтверждения говорит, что именно произойдёт; «Отмена» ничего не трогает.
    const confirm = page.getByRole('dialog', { name: `Удалить чек № ${sale.number}?` });
    await expect(confirm).toBeVisible();
    await expect(confirm.getByTestId('confirm-cancel-sale-dialog')).toContainText(
      'Товары вернутся на склад',
    );
    await confirm.getByRole('button', { name: 'Отмена' }).click();
    await expect(confirm).toBeHidden();
    await expect(row).not.toContainText('Удалён');

    await row.getByRole('button', { name: `Удалить чек № ${sale.number}` }).click();
    await page.getByTestId('confirm-cancel-sale').click();
    await expect(page.getByText(`Чек № ${sale.number} — удалён`)).toBeVisible();

    // Чек остаётся в истории — серым, с пометкой и без кнопки удаления.
    await expect(row).toContainText('Удалён');
    await expect(row).toContainText(`Удалил: ${ACCOUNTS.owner.name}`);
    await expect(row.getByTestId('sale-row-delete')).toHaveCount(0);

    // В самом чеке — штамп; вернуть по удалённому чеку уже нечего.
    await row.getByRole('button', { name: new RegExp(`Чек № ${sale.number}`) }).click();
    const receipt = receiptDialog(page, sale.number);
    await expect(receipt.getByTestId('receipt-canceled')).toContainText('ЧЕК УДАЛЁН');
    await expect(receipt.getByTestId('receipt-canceled')).toContainText(ACCOUNTS.owner.name);
    await expect(receipt.getByRole('button', { name: 'Возврат' })).toHaveCount(0);
    await expect(receipt.getByTestId('receipt-delete')).toHaveCount(0);
    await expect(receipt.getByRole('button', { name: 'Печать' })).toBeVisible();

    // Деньги и склад — как будто продажи не было.
    const after = await ownerApi<ShiftDto>('/shifts/current');
    expect(after.salesTotal).toBe(before.salesTotal);
    expect(after.salesCount).toBe(before.salesCount);
    expect(after.expectedCash).toBe(before.expectedCash);
    expect((await product()).stock).toBe(stockAfterSale + 1);
  });

  test('удаление из окна чека сразу показывает штамп', async ({ page }) => {
    await ensureShiftOpen(page);
    const sale = await sell();

    const row = await openHistoryRow(page, sale.number);
    await row.getByRole('button', { name: new RegExp(`Чек № ${sale.number}`) }).click();
    const receipt = receiptDialog(page, sale.number);
    await expect(receipt.getByTestId('receipt-canceled')).toHaveCount(0);

    await receipt.getByTestId('receipt-delete').click();
    await page.getByTestId('confirm-cancel-sale').click();

    await expect(receipt.getByTestId('receipt-canceled')).toBeVisible();
    await expect(receipt.getByTestId('receipt-delete')).toHaveCount(0);
    await expect(receipt.getByRole('button', { name: 'Возврат' })).toHaveCount(0);
  });

  test('чек с возвратом не удаляется — кнопка объясняет почему', async ({ page }) => {
    await ensureShiftOpen(page);
    const sale = await sell();
    await ownerApi('/returns', {
      method: 'POST',
      body: {
        id: randomUUID(),
        saleId: sale.id,
        items: [{ saleItemId: sale.items[0]!.id, quantity: 1 }],
      },
    });

    const row = await openHistoryRow(page, sale.number);
    const remove = row.getByRole('button', { name: `Удалить чек № ${sale.number}` });
    await expect(remove).toHaveAttribute('aria-disabled', 'true');
    // Для чтения с экрана кнопка помечена неактивной, но нажать её можно —
    // Playwright такое нажатие без force не делает.
    await remove.click({ force: true });

    await expect(page.getByText('По чеку уже был возврат — удалить его нельзя')).toBeVisible();
    await expect(page.getByTestId('confirm-cancel-sale-dialog')).toHaveCount(0);
    await expect(row).not.toContainText('Удалён');
  });
});

test.describe('Удаление чека — кассир', () => {
  test.use({ storageState: CASHIER_STATE });

  test('у кассира кнопки удаления нет ни в списке, ни в чеке', async ({ page }) => {
    await page.goto('/sales');
    const rows = page.getByTestId('sale-row');
    await rows.first().waitFor();
    await expect(page.getByTestId('sale-row-delete')).toHaveCount(0);

    await rows.first().getByRole('button', { name: /Чек №/ }).click();
    const receipt = page.getByRole('dialog');
    await expect(receipt.getByRole('button', { name: 'Печать' })).toBeVisible();
    await expect(receipt.getByTestId('receipt-delete')).toHaveCount(0);
  });
});
