import { expect, test, type Page } from '@playwright/test';
import {
  CASHIER_STATE,
  addProductBySearch,
  ensureShiftOpen,
  ensureStock,
  openCart,
} from './helpers';

/**
 * Долги клиентов: продажа «В долг» на кассе, список долгов, окно с историей,
 * погашение частями — наличными и на банк, возврат товара из долгового чека.
 */

const PRODUCT = { query: 'casio f-91w', name: 'Casio F-91W-1 классика' };

/** Оформляет продажу в долг и возвращает номер чека. */
async function sellInDebt(
  page: Page,
  customer: { name: string; phone: string },
  prepaid?: string,
): Promise<number> {
  await addProductBySearch(page, PRODUCT.query, PRODUCT.name);
  await openCart(page);
  await page.getByRole('button', { name: /^Оплатить/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'В долг', exact: true }).click();

  const form = dialog.getByTestId('debt-form');
  await form.getByLabel('Имя клиента').fill(customer.name);
  await form.getByLabel('Телефон клиента').fill(customer.phone);
  if (prepaid) await form.getByLabel('Оплачено сразу').fill(prepaid);
  await dialog.getByRole('button', { name: /^В долг ·/ }).click();

  await expect(page.getByRole('heading', { name: 'Продажа проведена' })).toBeVisible();
  const number = page.getByText(/^Чек № \d+$/).first();
  await expect(number).toBeVisible({ timeout: 15_000 });
  return Number((await number.innerText()).replace(/\D/g, ''));
}

async function openDebt(page: Page, name: string, tab?: 'Погашенные') {
  await page.goto('/debts');
  if (tab) await page.getByRole('tab', { name: tab, exact: true }).click();
  await page.getByRole('textbox', { name: 'Имя или телефон' }).fill(name);
  const row = page.getByTestId('debt-row').filter({ hasText: name });
  await expect(row).toHaveCount(1);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await row.click();
  const details = page.getByTestId('debt-details');
  await expect(details).toBeVisible();
  return { row, details };
}

test.describe('Долги клиентов', () => {
  test.use({ storageState: CASHIER_STATE });
  test.beforeEach(() => ensureStock(PRODUCT.name));

  test('продажа в долг с предоплатой, погашение частями — наличными и на банк', async ({
    page,
  }) => {
    await ensureShiftOpen(page);
    const name = `Фарход ${Date.now().toString().slice(-6)}`;

    // Без имени и телефона долг не оформить — и форма говорит, чего не хватает.
    await addProductBySearch(page, PRODUCT.query, PRODUCT.name);
    await openCart(page);
    await page.getByRole('button', { name: /^Оплатить/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'В долг', exact: true }).click();
    await dialog.getByRole('button', { name: /^В долг ·/ }).click();
    await expect(dialog.getByText('Укажите имя клиента')).toBeVisible();
    await expect(dialog.getByText('Укажите телефон: не меньше 7 цифр')).toBeVisible();

    // Всю сумму сразу — это уже не долг.
    await dialog.getByLabel('Оплачено сразу').fill('220');
    await expect(dialog.getByText('Сразу можно заплатить только часть')).toBeVisible();
    await page.keyboard.press('Escape');
    // Корзина пустеет: иначе следующая продажа ушла бы с двумя часами.
    await page.getByRole('button', { name: 'Очистить' }).click();
    await expect(page.getByText('Корзина пуста')).toBeVisible();

    await sellInDebt(page, { name, phone: '+992 90 555 12 34' }, '50');

    // В чеке и на экране продажи — кому записан долг и сколько.
    const debtCallout = page.getByTestId('sale-debt');
    await expect(debtCallout).toContainText(name);
    await expect(debtCallout).toContainText('170.00');
    await expect(page.locator('#receipt-printable').getByText(name)).toBeVisible();
    await page.getByRole('button', { name: 'Новая продажа' }).click();

    // Список: долг найден по имени, остаток 170.
    const { details } = await openDebt(page, name);
    await expect(details.getByText(PRODUCT.name)).toBeVisible();
    await expect(details.getByText('Погашений ещё не было')).toBeVisible();
    await expect(details.getByText('Оплачено сразу')).toBeVisible();

    // Погашение 70 наличными.
    await page.getByRole('button', { name: 'Погасить', exact: true }).click();
    const repay = page.getByRole('dialog', { name: 'Погашение долга' });
    await repay.getByLabel('Сумма').fill('500');
    await expect(repay.getByText(/Больше остатка долга/)).toBeVisible();
    await repay.getByLabel('Сумма').fill('70');
    await repay.getByRole('button', { name: /^Погасить · 70\.00/ }).click();
    await expect(page.getByText('Оплата принята: 70.00 с.')).toBeVisible();
    await expect(details.getByText('100.00').first()).toBeVisible();
    await expect(details.getByText(/Кассир|Фарход/).first()).toBeVisible();

    // Остаток — на Alif кнопкой «Весь остаток».
    await page.getByRole('button', { name: 'Погасить', exact: true }).click();
    await repay.getByRole('tab', { name: 'Безналичный' }).click();
    await expect(
      repay.getByRole('button', { name: 'Alif' }).locator('img[data-bank-logo="alif"]'),
    ).toBeVisible();
    await repay.getByRole('button', { name: 'Alif' }).click();
    await repay.getByRole('button', { name: 'Весь остаток' }).click();
    await repay.getByRole('button', { name: /^Погасить · 100\.00/ }).click();
    await expect(page.getByText(`${name} — Долг погашен полностью`)).toBeVisible();
    await expect(details.getByText('Погашен', { exact: true })).toBeVisible();
    await expect(details.getByText('Безналичный · Alif')).toBeVisible();
    await expect(details.locator('img[data-bank-logo="alif"]').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Погасить', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Погашенный — среди погашенных, а не среди открытых.
    await expect(page.getByTestId('debt-row').filter({ hasText: name })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Погашенные', exact: true }).click();
    await expect(page.getByTestId('debt-row').filter({ hasText: name })).toHaveCount(1);

    // Смена знает и про долг, и про погашения.
    await page.goto('/shift');
    const stat = page.getByTestId('debt-stat');
    await expect(stat.getByText('Отдано в долг')).toBeVisible();
    await expect(stat.getByText('Погашения долгов')).toBeVisible();
  });

  test('чек в истории продаж ведёт к долгу, возврат списывает долг, а не выдаёт деньги', async ({
    page,
  }) => {
    await ensureShiftOpen(page);
    const name = `Нилуфар ${Date.now().toString().slice(-6)}`;
    const number = await sellInDebt(page, { name, phone: '935551122' });
    await page.getByRole('button', { name: 'Новая продажа' }).click();

    await page.goto('/sales');
    await page.getByRole('textbox', { name: 'Найти по номеру чека' }).fill(String(number));
    const receipt = page.getByRole('button', { name: new RegExp(`Чек № ${number}\\b`) });
    await expect(receipt).toContainText('В долг');
    await expect(receipt).toContainText(name);
    await receipt.click();

    await page.getByRole('button', { name: 'Открыть долг' }).click();
    await expect(page.getByTestId('debt-details')).toContainText(name);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('debt-details')).toHaveCount(0);

    // Возврат всего чека: деньги за товар клиент не приносил — выдавать нечего.
    await page.getByRole('button', { name: 'Возврат', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Возврат' });
    await form.getByRole('button', { name: 'Количество +1' }).first().click();
    await expect(form.getByText('Спишется с долга клиента')).toBeVisible();
    await expect(form.getByText('Выдать наличными')).toBeVisible();
    await form.getByRole('button', { name: 'Оформить возврат' }).click();
    await expect(page.getByText('Возврат оформлен')).toBeVisible();

    // Весь долг списан возвратом — он среди погашенных.
    const { details } = await openDebt(page, name, 'Погашенные');
    await expect(details.getByText('Списано возвратом')).toBeVisible();
    await expect(details.getByText('Погашен', { exact: true })).toBeVisible();
  });
});
