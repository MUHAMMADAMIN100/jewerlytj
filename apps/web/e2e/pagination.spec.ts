import { expect, test } from '@playwright/test';
import { OWNER_STATE } from './helpers';

/**
 * Длинные списки — по 10 строк со страницами: история продаж (страницы
 * считает сервер) и товары (каталог приходит целиком и делится на экране).
 */
test.use({ storageState: OWNER_STATE });

test.describe('Страницы по 10', () => {
  test('история продаж листается и доступны старые чеки', async ({ page }) => {
    await page.goto('/sales');
    const rows = page.getByTestId('sale-row');
    await rows.first().waitFor();
    await expect(rows).toHaveCount(10);

    const range = page.getByTestId('pagination-range');
    await expect(range).toHaveText(/^1–10 из \d+$/);
    const total = Number((await range.innerText()).split('из ')[1]);
    expect(total).toBeGreaterThan(10);
    const firstOnPage1 = await rows.first().innerText();

    await page.getByRole('button', { name: 'Следующая страница' }).click();
    await expect(range).toHaveText(new RegExp(`^11–${Math.min(20, total)} из ${total}$`));
    await expect(page.getByRole('button', { name: 'Страница 2' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(rows.first()).not.toHaveText(firstOnPage1);

    // Новый отбор — снова с первой страницы.
    await page
      .getByRole('group', { name: 'Оплата' })
      .getByRole('button', { name: 'Наличные' })
      .click();
    await expect(range).toHaveText(/^1–10 из \d+$/);
    await expect(page.getByRole('button', { name: 'Предыдущая страница' })).toBeDisabled();
  });

  test('товары делятся на страницы по 10', async ({ page }) => {
    await page.goto('/products');
    const range = page.getByTestId('pagination-range');
    await expect(range).toHaveText(/^1–10 из \d+$/);
    const firstPage = await page.locator('main').innerText();

    await page.getByRole('button', { name: 'Следующая страница' }).click();
    await expect(range).toHaveText(/^11–\d+ из \d+$/);
    expect(await page.locator('main').innerText()).not.toBe(firstPage);

    // Поиск открывает первую страницу найденного. Ждём, пока список
    // обновится: до этого на экране прежний, приглушённый.
    await page.getByRole('textbox', { name: 'Поиск' }).first().fill('casio');
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    if ((await range.count()) > 0) await expect(range).toHaveText(/^1–/);
  });
});
