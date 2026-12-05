import { expect, test, type Page } from '@playwright/test';
import type { OrderDto, ProductDto } from '@chrono/shared';
import { CASHIER_STATE, OWNER_STATE, ensureShiftOpen, ownerApi } from './helpers';

/**
 * Заказы с сайта: внесли — товар забронирован, изменили — бронь пересчитана,
 * продали — чек в смене и истории с меткой «С сайта», удалили чек — заказ
 * снова новый. Удалить заказ может только владелец.
 */

async function makeProduct(name: string, price: number, stock: number): Promise<ProductDto> {
  return ownerApi<ProductDto>('/products', {
    method: 'POST',
    body: { nameRu: name, price, stock },
  });
}

const stockOf = async (id: string) => (await ownerApi<ProductDto>(`/products/${id}`)).stock;

async function openOrder(page: Page, search: string) {
  await page.goto('/orders');
  await page.getByRole('textbox', { name: 'Имя, телефон или номер заказа' }).fill(search);
  const row = page.getByTestId('order-row').filter({ hasText: search });
  await expect(row).toHaveCount(1);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await row.click();
  const details = page.getByTestId('order-details');
  await expect(details).toBeVisible();
  return details;
}

test.describe('Заказы с сайта — владелец', () => {
  test.use({ storageState: OWNER_STATE });

  test('новый заказ бронирует товар, правка пересчитывает бронь, продажа — чек с сайта', async ({
    page,
  }) => {
    await ensureShiftOpen(page);
    const tag = Date.now().toString().slice(-6);
    const product = await makeProduct(`Заказ e2e часы ${tag}`, 12_000, 3);
    const customer = `Клиент сайта ${tag}`;

    await page.goto('/orders');
    await page.getByTestId('new-order').click();
    const editor = page.getByTestId('order-editor');
    await expect(editor).toBeVisible();

    // Без клиента и товаров заказ не сохранить — и форма говорит, чего нет.
    await page.getByTestId('order-save').click();
    await expect(editor.getByText('Укажите имя клиента')).toBeVisible();
    await expect(editor.getByText('Добавьте хотя бы один товар')).toBeVisible();

    await page.getByLabel('Имя клиента', { exact: true }).fill(customer);
    await page.getByLabel('Телефон клиента', { exact: true }).fill('+992 90 321 54 76');
    await page.getByLabel('Адрес доставки · необязательно').fill('Душанбе, Айни 45');
    await page.getByRole('textbox', { name: 'Добавить товар' }).fill(`заказ e2e часы ${tag}`);
    const results = page.getByTestId('order-product-results');
    await results.getByRole('button', { name: new RegExp(`Заказ e2e часы ${tag}`) }).click();

    const line = page.getByTestId('order-line');
    await expect(line).toContainText('на складе: 3');
    await line.getByRole('button', { name: 'Количество +1' }).click();
    await expect(line.getByTestId('order-line-quantity')).toHaveText('2');
    await expect(page.getByTestId('order-editor-total')).toContainText('240.00');
    await page.getByTestId('order-save').click();

    const details = page.getByTestId('order-details');
    await expect(details).toBeVisible();
    await expect(details).toContainText(customer);
    await expect(details).toContainText('Душанбе, Айни 45');
    await expect(page.getByTestId('order-reserved')).toContainText('Товар забронирован');
    expect(await stockOf(product.id)).toBe(1);

    // Правка: ещё одна штука — больше нет на складе, «+1» гаснет.
    await page.getByTestId('order-edit').click();
    const editLine = page.getByTestId('order-line');
    await expect(editLine).toContainText('на складе: 3');
    const plus = editLine.getByRole('button', { name: 'Количество +1' });
    await plus.click();
    await expect(editLine.getByTestId('order-line-quantity')).toHaveText('3');
    await expect(plus).toBeDisabled();
    await page.getByTestId('order-save').click();
    await expect(details).toContainText('360.00');
    expect(await stockOf(product.id)).toBe(0);

    // Продажа: окно оплаты, как на кассе.
    await page.getByTestId('order-sell').click();
    const payment = page.getByRole('dialog', { name: 'Оплата' });
    await payment.getByRole('button', { name: /^Оплатить/ }).click();
    const sold = page.getByTestId('order-sold');
    await expect(sold).toBeVisible({ timeout: 15_000 });
    const orderNumberText = (await sold.innerText()).match(/Заказ № (\d+)/)?.[1];
    const receiptNumber = (await sold.innerText()).match(/Чек № (\d+)/)?.[1];
    expect(orderNumberText).toBeTruthy();
    expect(receiptNumber).toBeTruthy();
    await page.getByRole('button', { name: 'Закрыть', exact: true }).last().click();

    await expect(details).toContainText('Продан');
    await expect(
      page.getByRole('button', { name: `Открыть чек · Чек № ${receiptNumber}` }),
    ).toBeVisible();
    // Бронь превратилась в продажу — остаток не изменился.
    expect(await stockOf(product.id)).toBe(0);

    // В истории продаж — метка «С сайта».
    await page.goto('/sales');
    await page.getByRole('textbox', { name: 'Найти по номеру чека' }).fill(String(receiptNumber));
    const row = page.getByTestId('sale-row');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('С сайта');

    // Чек удалили — заказ снова новый, товар по-прежнему в брони.
    await row.getByRole('button', { name: `Удалить чек № ${receiptNumber}` }).click();
    await page.getByTestId('confirm-cancel-sale').click();
    await expect(row).toContainText('Удалён');
    expect(await stockOf(product.id)).toBe(0);
    const reopened = await openOrder(page, customer);
    await expect(reopened).toContainText('Новый');
    await expect(page.getByTestId('order-sell')).toBeVisible();
  });

  test('удаление заказа снимает бронь и оставляет его во вкладке «Удалённые»', async ({ page }) => {
    const tag = Date.now().toString().slice(-6);
    const product = await makeProduct(`Заказ e2e ремешок ${tag}`, 5_000, 4);
    const customer = `Отказ ${tag}`;
    await ownerApi<OrderDto>('/orders', {
      method: 'POST',
      body: {
        customerName: customer,
        customerPhone: '+992 93 111 22 33',
        items: [{ productId: product.id, quantity: 2, discount: 0 }],
      },
    });
    expect(await stockOf(product.id)).toBe(2);

    await openOrder(page, customer);
    await page.getByTestId('order-delete').click();
    const confirm = page.getByTestId('confirm-cancel-order-dialog');
    await expect(confirm).toContainText('товар вернётся на склад');
    await page.getByTestId('confirm-cancel-order').click();
    await expect(page.getByTestId('order-details')).toContainText('Удалён');
    expect(await stockOf(product.id)).toBe(4);

    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: /Удалённые/ }).click();
    await expect(page.getByTestId('order-row').filter({ hasText: customer })).toContainText(
      'Удалил',
    );
  });
});

test.describe('Заказы с сайта — кассир', () => {
  test.use({ storageState: CASHIER_STATE });

  test('кассир видит, меняет и продаёт заказы, но не удаляет', async ({ page }) => {
    await ensureShiftOpen(page);
    const tag = Date.now().toString().slice(-6);
    const product = await makeProduct(`Заказ e2e кассир ${tag}`, 3_000, 2);
    const customer = `Кассирский ${tag}`;
    await ownerApi<OrderDto>('/orders', {
      method: 'POST',
      body: {
        customerName: customer,
        customerPhone: '+992 92 555 66 77',
        items: [{ productId: product.id, quantity: 1, discount: 0 }],
      },
    });

    await openOrder(page, customer);
    await expect(page.getByTestId('order-edit')).toBeVisible();
    await expect(page.getByTestId('order-sell')).toBeVisible();
    await expect(page.getByTestId('order-delete')).toHaveCount(0);

    await page.getByTestId('order-sell').click();
    await page
      .getByRole('dialog', { name: 'Оплата' })
      .getByRole('button', { name: /^Оплатить/ })
      .click();
    await expect(page.getByTestId('order-sold')).toBeVisible({ timeout: 15_000 });
  });
});
