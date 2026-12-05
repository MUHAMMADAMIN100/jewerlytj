import { expect, test, type Page } from '@playwright/test';
import {
  CASHIER_STATE,
  OWNER_STATE,
  addProductBySearch,
  ensureShiftOpen,
  openCart,
} from './helpers';

/**
 * Безналичная оплата: «Наличные» или «Безналичный», а внутри безнала — банк
 * из справочника владельца («Карта DC», «Alif»). Банк выбирается обязательно:
 * вечером каждый сверяется со своей выпиской.
 */

/** Сколько пришло на банк за текущую смену — по строке разбивки на экране смены. */
async function channelAmount(page: Page, name: string): Promise<number> {
  await page.goto('/shift');
  const row = page.getByTestId('cashless-stat').locator('li').filter({ hasText: name });
  await expect(row).toBeVisible();
  const text = (await row.locator('span').last().innerText()).replace(/\s/g, '');
  return Math.round(Number(text) * 100);
}

async function openPayment(page: Page) {
  await openCart(page);
  await page.getByRole('button', { name: /^Оплатить/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Оплата' })).toBeVisible();
  return dialog;
}

test.describe('Безнал на кассе', () => {
  test.use({ storageState: CASHIER_STATE });

  test('только «Наличные» и «Безналичный», банк обязателен, чек и смена его показывают', async ({
    page,
  }) => {
    await ensureShiftOpen(page);
    const alifBefore = await channelAmount(page, 'Alif');

    await addProductBySearch(page, 'casio f-91w', 'Casio F-91W-1 классика');
    const dialog = await openPayment(page);

    // Способов оплаты ровно два, прежних «Карта» и «Перевод» нет.
    await expect(dialog.getByRole('button', { name: 'Наличные', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Безналичный', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Карта', exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Перевод', exact: true })).toHaveCount(0);

    // Банки появляются только после «Безналичный».
    const banks = dialog.getByRole('group', { name: 'Куда пришли деньги?' });
    await expect(banks).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Безналичный', exact: true }).click();
    await expect(banks.getByRole('button', { name: 'Карта DC' })).toBeVisible();
    await expect(banks.getByRole('button', { name: 'Alif' })).toBeVisible();

    // Без выбора банка провести нельзя.
    const pay = dialog.getByRole('button', { name: /^Оплатить/ });
    await expect(dialog.getByRole('alert')).toHaveText('Выберите, куда пришли деньги');
    await expect(pay).toBeDisabled();

    // Логотипы банков — картинкой рядом с названием; имя кнопки остаётся
    // текстом, поэтому «Alif» находится как раньше.
    await expect(
      banks.getByRole('button', { name: 'Alif' }).locator('img[data-bank-logo="alif"]'),
    ).toBeVisible();
    await expect(
      banks.getByRole('button', { name: 'Карта DC' }).locator('img[data-bank-logo="dc"]'),
    ).toBeVisible();
    await banks.getByRole('button', { name: 'Alif' }).click();
    await expect(banks.getByRole('button', { name: 'Alif' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    // Сдачи при безнале не бывает.
    await expect(dialog.getByText('Сдача')).toHaveCount(0);
    await pay.click();

    await expect(page.getByRole('heading', { name: 'Продажа проведена' })).toBeVisible();
    await expect(page.getByText(/Чек № \d+/).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Безналичный · Alif')).toBeVisible();
    const receipt = page.locator('#receipt-printable');
    await expect(receipt.locator('img[data-bank-logo="alif"]')).toBeVisible();

    // На печать логотип не идёт: чековый принтер картинки мажет. Окно печати
    // не даём закрыть, чтобы заглянуть в него.
    await page.evaluate(() => {
      const open = window.open;
      window.open = (...args) => {
        const popup = open.apply(window, args);
        if (popup) {
          popup.print = () => {};
          popup.close = () => {};
        }
        return popup;
      };
    });
    const [printed] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('button', { name: 'Печать' }).click(),
    ]);
    await expect(printed.getByText('Безналичный · Alif')).toBeVisible();
    await expect(printed.locator('img')).toHaveCount(0);
    await printed.close();
    await page.getByRole('button', { name: 'Новая продажа' }).click();

    // Смена: деньги легли именно на Alif, и у банка в смене — его логотип.
    await expect.poll(() => channelAmount(page, 'Alif')).toBe(alifBefore + 22_000);
    await expect(
      page
        .getByTestId('cashless-stat')
        .locator('li', { hasText: 'Alif' })
        .locator('img[data-bank-logo="alif"]'),
    ).toBeVisible();
  });

  test('смешанная оплата: часть наличными, остаток на выбранный банк', async ({ page }) => {
    await ensureShiftOpen(page);
    const dcBefore = await channelAmount(page, 'Карта DC');

    await addProductBySearch(page, 'casio f-91w', 'Casio F-91W-1 классика');
    const dialog = await openPayment(page);

    await dialog.getByRole('button', { name: /Наличные \+ Безналичный/ }).click();
    await dialog.getByLabel('Наличными').fill('20');

    const pay = dialog.getByRole('button', { name: /^Оплатить/ });
    await expect(pay).toBeDisabled();

    const banks = dialog.getByRole('group', { name: 'Куда пришли деньги?' });
    await banks.getByRole('button', { name: 'Карта DC' }).click();
    await expect(dialog.getByText('Безналичный · Карта DC')).toBeVisible();
    await expect(pay).toBeEnabled();
    await pay.click();

    await expect(page.getByText(/Чек № \d+/).first()).toBeVisible({ timeout: 15_000 });
    const receipt = page.locator('#receipt-printable');
    await expect(receipt.getByText('Наличные', { exact: true })).toBeVisible();
    await expect(receipt.getByText('20.00', { exact: true })).toBeVisible();
    await expect(receipt.getByText('Безналичный · Карта DC')).toBeVisible();
    await expect(receipt.getByText('200.00', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Новая продажа' }).click();

    await expect.poll(() => channelAmount(page, 'Карта DC')).toBe(dcBefore + 20_000);
  });
});

test.describe('Способы безнала в настройках', () => {
  test('новый банк сразу появляется на кассе, скрытый — сразу пропадает', async ({ browser }) => {
    const ownerContext = await browser.newContext({ storageState: OWNER_STATE });
    const cashierContext = await browser.newContext({ storageState: CASHIER_STATE });
    const owner = await ownerContext.newPage();
    const cashier = await cashierContext.newPage();
    const name = `Эсхата ${Date.now().toString().slice(-5)}`;

    try {
      // Кассир уже стоит в окне оплаты — как в жизни, когда владелец что-то
      // меняет посреди продажи.
      await ensureShiftOpen(cashier);
      await addProductBySearch(cashier, 'casio f-91w', 'Casio F-91W-1 классика');
      const dialog = await openPayment(cashier);
      await dialog.getByRole('button', { name: 'Безналичный', exact: true }).click();
      const banks = dialog.getByRole('group', { name: 'Куда пришли деньги?' });
      await expect(banks.getByRole('button', { name: 'Alif' })).toBeVisible();

      await owner.goto('/settings/payments');
      const card = owner.getByRole('list', { name: 'Способы безнала' });
      await expect(card.getByText('Карта DC', { exact: true })).toBeVisible();

      await owner.getByRole('textbox', { name: 'Добавить способ' }).fill(name);
      await owner.getByRole('button', { name: 'Добавить способ' }).click();
      await expect(card.getByText(name, { exact: true })).toBeVisible();
      // Логотип подбирается по названию — настраивать ничего не нужно.
      await expect(
        card.locator(`[data-channel-name="${name}"]`).locator('img[data-bank-logo="eskhata"]'),
      ).toBeVisible();

      // Без перезагрузки кассы.
      await expect(banks.getByRole('button', { name })).toBeVisible();
      await expect(
        banks.getByRole('button', { name }).locator('img[data-bank-logo="eskhata"]'),
      ).toBeVisible();
      await banks.getByRole('button', { name }).click();

      // Владелец скрывает способ, который кассир как раз выбрал: кнопка
      // пропадает, выбор снимается, провести на скрытый способ нельзя.
      await owner.getByRole('switch', { name: new RegExp(name) }).click();
      await expect(card.locator(`[data-channel-name="${name}"]`).getByText('Скрыт')).toBeVisible();
      await expect(banks.getByRole('button', { name })).toHaveCount(0);
      await expect(dialog.getByRole('button', { name: /^Оплатить/ })).toBeDisabled();

      // Продаж по нему не было — можно удалить совсем.
      await owner.getByRole('button', { name: `Удалить: ${name}` }).click();
      await expect(card.getByText(name, { exact: true })).toHaveCount(0);

      // Способ с продажами удалить нельзя — у него нет кнопки удаления.
      await expect(owner.getByRole('button', { name: 'Удалить: Карта DC' })).toHaveCount(0);
    } finally {
      await ownerContext.close();
      await cashierContext.close();
    }
  });
});
