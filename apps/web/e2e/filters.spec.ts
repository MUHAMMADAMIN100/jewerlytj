import { expect, test } from '@playwright/test';
import { OWNER_STATE } from './helpers';

/**
 * Фильтры: способ оплаты и период в истории продаж, категория на товарах.
 */
test.use({ storageState: OWNER_STATE });

test.describe('Фильтры', () => {
  test('история продаж: способ оплаты, банк, период и сброс', async ({ page }) => {
    await page.goto('/sales');
    const summary = page.getByTestId('sales-summary');
    await expect(summary).toContainText(/Найдено: \d+/);
    await page.getByRole('button', { name: /Чек №/ }).first().waitFor();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    const everything = (await summary.textContent()) ?? '';

    // «В долг» — только чеки, где часть суммы взята в долг.
    const payment = page.getByRole('group', { name: 'Оплата' });
    await payment.getByRole('button', { name: 'В долг' }).click();
    await expect(summary).not.toHaveText(everything);
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    const receipts = page.getByRole('button', { name: /Чек №/ });
    const shown = Math.min(await receipts.count(), 5);
    for (let index = 0; index < shown; index += 1) {
      await expect(receipts.nth(index)).toContainText('В долг');
    }

    // Банк выбирается только у безнала.
    const banks = page.getByRole('group', { name: 'Куда пришли деньги?' });
    await expect(banks).toHaveCount(0);
    await payment.getByRole('button', { name: 'Безналичный' }).click();
    await expect(banks.getByRole('button', { name: 'Все банки' })).toBeVisible();
    await banks.getByRole('button', { name: 'Alif' }).click();
    await expect(banks.getByRole('button', { name: 'Alif' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(
      banks.getByRole('button', { name: 'Alif' }).locator('img[data-bank-logo="alif"]'),
    ).toBeVisible();

    // Свой период — два поля даты.
    await page
      .getByRole('group', { name: 'Период' })
      .getByRole('button', { name: 'Свой период' })
      .click();
    await expect(page.getByLabel('С', { exact: true })).toBeVisible();
    await expect(page.getByLabel('По', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Сбросить' }).click();
    await expect(summary).toHaveText(everything);
    await expect(page.getByRole('button', { name: 'Сбросить' })).toHaveCount(0);
  });

  test('товары: категория выбирается в строке поиска', async ({ page }) => {
    await page.goto('/products');
    await page.getByTestId('product-card').first().waitFor();
    const category = page.getByRole('combobox', { name: 'Категория' });
    await expect(category).toHaveText(/Все категории/);

    await category.click();
    await page.getByRole('option', { name: /^Батарейки и уход/ }).click();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    const rows = page.getByTestId('product-card');
    await expect(rows.first()).toBeVisible();
    for (const text of await rows.allInnerTexts()) {
      expect(text).toMatch(/Батарейка|Салфетка|Шкатулка/);
    }

    // Форма нового товара — без артикула.
    await page.getByRole('button', { name: /Новый товар/ }).click();
    await expect(page.getByRole('dialog').getByLabel('Название', { exact: true })).toBeVisible();
    await expect(page.getByRole('dialog').getByText('Артикул')).toHaveCount(0);
  });
});
