import { expect, test, type Page } from '@playwright/test';
import type { ExpenseCategoryDto, ExpenseDto, ExpenseListDto, ShiftDto } from '@chrono/shared';
import { ACCOUNTS, CASHIER_STATE, OWNER_STATE, ensureShiftOpen, ownerApi } from './helpers';

/**
 * Расходы магазина.
 *
 * Кассир выдаёт деньги из кассы: «Должно быть в кассе» уменьшается, больше,
 * чем в ящике, выдать нельзя, а владелец видит расход у себя без обновления
 * страницы. Владелец записывает задним числом со своей статьёй, исправляет и
 * удаляет — удалённый уходит на свою вкладку. В отчётах — «Расходы» и
 * «Чистая прибыль» с разбором по статьям.
 */

/** Местная дата по Душанбе со сдвигом в днях, как в приложении. */
const localDay = (offset = 0) =>
  new Date(Date.now() + 5 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);

/** Сумма, как её пишет приложение: «1 234.50». */
function money(diram: number): string {
  const whole = String(Math.trunc(Math.abs(diram) / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const text = `${whole}.${String(Math.abs(diram) % 100).padStart(2, '0')}`;
  return diram < 0 ? `−${text}` : text;
}

/** Открытая смена кассира — через API владельца, он видит все смены. */
async function cashierShift(): Promise<ShiftDto> {
  const shifts = await ownerApi<ShiftDto[]>('/shifts');
  const open = shifts.find(
    (shift) => !shift.closedAt && shift.cashierName === ACCOUNTS.cashier.name,
  );
  if (!open) throw new Error('У кассира нет открытой смены');
  return open;
}

/** Действующие расходы за сегодня — для уборки за тестом. */
async function todayExpenses(): Promise<ExpenseDto[]> {
  const today = localDay();
  const list = await ownerApi<ExpenseListDto>(
    `/expenses?from=${today}&to=${today}&pageSize=100`,
  );
  return list.items;
}

async function removeExpenses(tag: string) {
  const all = await ownerApi<ExpenseListDto>(
    `/expenses?from=${localDay(-29)}&to=${localDay()}&pageSize=100`,
  );
  for (const expense of all.items.filter((item) => item.comment?.includes(tag))) {
    await ownerApi(`/expenses/${expense.id}`, { method: 'DELETE' });
  }
}

/** Статья в выпадающем списке формы. */
async function pickCategory(page: Page, name: string) {
  await page.getByTestId('expense-form').getByRole('combobox', { name: 'Статья' }).click();
  await page.getByRole('option', { name, exact: true }).click();
}

test.describe('Расходы — кассир', () => {
  test.use({ storageState: CASHIER_STATE });

  test('расход из кассы уменьшает «Должно быть в кассе», лишнего не выдать', async ({
    page,
    browser,
  }) => {
    const tag = `e2e-${Date.now().toString().slice(-6)}`;
    await ensureShiftOpen(page, '500');
    const before = await cashierShift();

    // Владелец держит раздел открытым на другом устройстве.
    const ownerContext = await browser.newContext({ storageState: OWNER_STATE });
    const ownerPage = await ownerContext.newPage();
    await ownerPage.goto('/expenses');
    await ownerPage.getByRole('button', { name: 'Сегодня', exact: true }).click();
    await expect(ownerPage.getByTestId('expenses-summary')).toContainText('Найдено');

    try {
      await page.goto('/expenses');
      await expect(page.getByRole('heading', { name: 'Расходы', exact: true })).toBeVisible();
      // Удалённых кассир не видит — вкладок у него нет.
      await expect(page.getByRole('tab')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Сегодня', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      await page.getByTestId('new-expense').click();
      const form = page.getByTestId('expense-form');
      await expect(form).toBeVisible();
      // У кассира с открытой сменой — сразу «Из кассы», и видно, сколько там.
      await expect(form.getByRole('tab', { name: 'Из кассы', exact: true })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(page.getByTestId('expense-cash-left')).toContainText(
        money(before.expectedCash),
      );
      // Даты у кассира нет: его расход всегда сегодняшний.
      await expect(page.getByTestId('expense-date')).toHaveCount(0);

      const save = page.getByTestId('save-expense');
      await page.getByTestId('expense-amount').fill(String(before.expectedCash / 100 + 1));
      await expect(form.getByText('В кассе по расчёту только')).toBeVisible();
      await pickCategory(page, 'Доставка');
      await expect(save).toBeDisabled();

      await page.getByTestId('expense-amount').fill('1.50');
      await page.getByTestId('expense-comment').fill(`Курьер ${tag}`);
      await expect(save).toBeEnabled();
      await save.click();
      await expect(page.getByText('Расход записан: 1.50 с.')).toBeVisible();

      const row = page.getByTestId('expense-row').filter({ hasText: tag });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText('Доставка');
      await expect(row).toContainText('Из кассы');
      // Кассир свои расходы не правит: строка не нажимается.
      await expect(page.getByRole('button', { name: new RegExp(tag) })).toHaveCount(0);

      // Владелец увидел расход без обновления страницы.
      await expect(ownerPage.getByTestId('expense-row').filter({ hasText: tag })).toContainText(
        `Записал: ${ACCOUNTS.cashier.name}`,
      );

      const after = await cashierShift();
      expect(after.expectedCash).toBe(before.expectedCash - 150);
      expect(after.expensesCash).toBe(before.expensesCash + 150);

      await page.goto('/shift');
      await expect(page.getByText('Расходы из кассы')).toBeVisible();
    } finally {
      await ownerContext.close();
      await removeExpenses(tag);
    }
  });
});

test.describe('Расходы — владелец', () => {
  test.use({ storageState: OWNER_STATE });

  test('задним числом со своей статьёй, правка, удаление в «Удалённые»', async ({ page }) => {
    const tag = `e2e-${Date.now().toString().slice(-6)}`;
    const categoryName = `Статья ${tag}`;
    const threeDaysAgo = localDay(-3);
    const [year, month, day] = threeDaysAgo.split('-');

    try {
      await page.goto('/expenses');
      await expect(page.getByRole('button', { name: 'Месяц', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await page.getByTestId('new-expense').click();
      const form = page.getByTestId('expense-form');
      // У владельца по умолчанию — не из кассы: аренду платят не из ящика.
      await expect(form.getByRole('tab', { name: 'Не из кассы', exact: true })).toHaveAttribute(
        'aria-selected',
        'true',
      );

      await page.getByTestId('expense-amount').fill('2500');
      // Набранная заново готовая статья просто выбирается — второй «Аренды» нет.
      await page.getByTestId('new-expense-category').click();
      await page.getByTestId('expense-category-name').fill('аренда');
      await page.getByTestId('add-expense-category').click();
      await expect(form.getByRole('combobox', { name: 'Статья' })).toHaveText('Аренда');
      const sameCount = (await ownerApi<ExpenseCategoryDto[]>('/expense-categories')).filter(
        (category) => category.name.toLowerCase() === 'аренда',
      );
      expect(sameCount).toHaveLength(1);

      await page.getByTestId('new-expense-category').click();
      await page.getByTestId('expense-category-name').fill('Я');
      await page.getByTestId('add-expense-category').click();
      await expect(form.getByText('Название статьи — хотя бы две буквы')).toBeVisible();
      await page.getByTestId('expense-category-name').fill(categoryName);
      await page.getByTestId('add-expense-category').click();
      // Новая статья сразу выбрана.
      await expect(form.getByRole('combobox', { name: 'Статья' })).toHaveText(categoryName);

      await page.getByTestId('expense-date').fill(threeDaysAgo);
      await page.getByTestId('expense-comment').fill(`Аренда склада ${tag}`);
      await page.getByTestId('save-expense').click();
      await expect(page.getByText('Расход записан: 2 500.00 с.')).toBeVisible();

      const row = page.getByTestId('expense-row').filter({ hasText: tag });
      await expect(row).toContainText(categoryName);
      await expect(row).toContainText('Не из кассы');
      await expect(row).toContainText(`${day}.${month}.${year}`);
      await expect(row).toContainText(`Записал: ${ACCOUNTS.owner.name}`);

      // За сегодня его нет: он записан на три дня назад.
      await page.getByRole('button', { name: 'Сегодня', exact: true }).click();
      await expect(page.getByTestId('expense-row').filter({ hasText: tag })).toHaveCount(0);
      await page.getByRole('button', { name: '7 дней', exact: true }).click();
      await expect(row).toHaveCount(1);
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);

      // Правка: сумма.
      await row.click();
      await expect(page.getByRole('heading', { name: 'Изменить расход' })).toBeVisible();
      await expect(page.getByTestId('expense-amount')).toHaveValue('2500.00');
      await page.getByTestId('expense-amount').fill('3000');
      await page.getByTestId('save-expense').click();
      await expect(page.getByText('Расход исправлен: 3 000.00 с.')).toBeVisible();
      await expect(row).toContainText('3 000.00');

      // Удаление — с подтверждением, расход уходит в «Удалённые».
      await row.click();
      await page.getByTestId('delete-expense').click();
      await page.getByTestId('confirm-delete-expense').click();
      await expect(page.getByText('Расход удалён')).toBeVisible();
      await expect(page.getByTestId('expense-row').filter({ hasText: tag })).toHaveCount(0);

      await page.getByRole('tab', { name: /Удалённые/ }).click();
      const deletedRow = page.getByTestId('expense-row').filter({ hasText: tag });
      await expect(deletedRow).toContainText(`Удалил: ${ACCOUNTS.owner.name}`);
      // Удалённый не исправить: строка не нажимается.
      await expect(page.getByRole('button', { name: new RegExp(tag) })).toHaveCount(0);
    } finally {
      await removeExpenses(tag);
    }
  });

  test('в отчётах — «Расходы», «Чистая прибыль» и разбор по статьям', async ({ page }) => {
    const tag = `e2e-${Date.now().toString().slice(-6)}`;
    const categories = await ownerApi<ExpenseCategoryDto[]>('/expense-categories');
    const ads = categories.find((category) => category.code === 'ADS')!;
    await ownerApi('/expenses', {
      method: 'POST',
      body: {
        id: crypto.randomUUID(),
        amount: 12_345,
        categoryId: ads.id,
        fromCash: false,
        comment: `Реклама ${tag}`,
      },
    });

    try {
      const today = localDay();
      const summary = await ownerApi<{
        profit: number;
        netProfit: number;
        expenses: { total: number };
      }>(`/reports/summary?from=${today}&to=${today}`);
      expect(summary.netProfit).toBe(summary.profit - summary.expenses.total);
      expect(summary.expenses.total).toBeGreaterThanOrEqual(12_345);
      // Сумма в отчёте совпадает с суммой дня в разделе расходов.
      const listed = (await todayExpenses()).reduce((sum, item) => sum + item.amount, 0);
      expect(summary.expenses.total).toBe(listed);

      await page.goto('/reports');
      const cards = page.getByTestId('report-expenses');
      await expect(cards).toContainText('Расходы');
      await expect(cards).toContainText('Чистая прибыль');

      await cards.getByRole('button', { name: /Расходы/ }).click();
      const details = page.getByTestId('expense-details');
      await expect(details).toContainText('Прибыль с продаж');
      await expect(details).toContainText('Чистая прибыль');
      await expect(details).toContainText('Реклама');

      await page.getByRole('button', { name: 'Открыть расходы' }).click();
      await expect(page).toHaveURL(/\/expenses\?period=today/);
      await expect(page.getByRole('button', { name: 'Сегодня', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('expense-row').filter({ hasText: tag })).toContainText(
        'Реклама',
      );
    } finally {
      await removeExpenses(tag);
    }
  });
});
