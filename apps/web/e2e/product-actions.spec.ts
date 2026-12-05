import { expect, test, type Page } from '@playwright/test';
import type { ProductDto } from '@chrono/shared';
import {
  CASHIER_STATE,
  OWNER_STATE,
  ensureShiftOpen,
  escapeRegExp,
  findProductCard,
  openCart,
  openCatalog,
  ownerApi,
  waitForPos,
} from './helpers';

/**
 * Правка и удаление товара владельцем: с кассы через меню «⋯» и из списка
 * товаров кнопкой «Удалить». Удаление — в архив после подтверждения; у
 * кассира ни меню, ни кнопки нет.
 */

async function createProduct(suffix: string): Promise<ProductDto> {
  return ownerApi<ProductDto>('/products', {
    method: 'POST',
    body: {
      nameRu: `Часы на удаление ${suffix} ${Date.now().toString().slice(-6)}`,
      price: 1000,
      stock: 3,
    },
  });
}

async function openPosCatalog(page: Page, query: string) {
  await page.goto('/');
  await waitForPos(page);
  await openCatalog(page);
  await page.getByRole('textbox', { name: 'Поиск' }).first().fill(query);
}

test.describe('Действия с товаром у владельца', () => {
  test.use({ storageState: OWNER_STATE });

  test('с кассы: «⋯» → «Изменить» правит товар, «Удалить» убирает его и из корзины', async ({
    page,
  }) => {
    await ensureShiftOpen(page);
    const product = await createProduct('касса');
    await openPosCatalog(page, product.nameRu);
    const row = page.getByRole('button', { name: new RegExp(escapeRegExp(product.nameRu)) });
    await expect(row).toBeVisible();

    // Правка прямо с кассы — той же формой, что в «Товарах».
    const menu = page.getByRole('button', { name: 'Действия с товаром' });
    await menu.click();
    await page.getByRole('menuitem', { name: 'Изменить' }).click();
    const form = page.getByRole('dialog');
    await expect(form.getByLabel('Название', { exact: true })).toHaveValue(product.nameRu);
    await form.getByLabel('Цена продажи').fill('12');
    await form.getByRole('button', { name: 'Сохранить' }).click();
    await expect(form).toBeHidden();
    await expect(row).toContainText('12.00');

    // Товар в корзине, затем удаление: отмена ничего не меняет, подтверждение
    // убирает товар и с кассы, и из корзины.
    await row.click();
    await openCart(page);
    await expect(page.getByTestId('cart-item').filter({ hasText: product.nameRu })).toBeVisible();
    await openCatalog(page);
    await menu.click();
    await page.getByRole('menuitem', { name: 'Удалить' }).click();
    const confirm = page.getByTestId('confirm-archive-dialog');
    await expect(confirm).toContainText(product.nameRu);
    await page.getByRole('button', { name: 'Отмена' }).click();
    await expect(confirm).toBeHidden();
    await expect(row).toBeVisible();

    await menu.click();
    await page.getByRole('menuitem', { name: 'Удалить' }).click();
    await page.getByTestId('confirm-archive').click();
    await expect(page.getByText(`${product.nameRu} — В архиве`)).toBeVisible();
    await expect(row).toHaveCount(0);
    await openCart(page);
    await expect(page.getByTestId('cart-item')).toHaveCount(0);
  });

  test('в товарах: кнопка «Удалить» у строки отправляет товар в архив', async ({ page }) => {
    const product = await createProduct('список');
    await page.goto('/products');
    const card = await findProductCard(page, product.nameRu, product.nameRu);
    await card.getByRole('button', { name: 'Удалить' }).click();
    await page.getByTestId('confirm-archive').click();
    await expect(page.getByText(`${product.nameRu} — В архиве`)).toBeVisible();
    await expect(card).toHaveCount(0);

    // В архиве кнопки «Удалить» уже нет — только «Вернуть из архива» в форме.
    await page.getByRole('button', { name: 'Фильтры' }).click();
    await page.getByRole('switch', { name: 'Показать архив' }).click();
    await expect(card).toBeVisible();
    await expect(card.getByRole('button', { name: 'Удалить' })).toHaveCount(0);
  });
});

test.describe('Действия с товаром у кассира', () => {
  test.use({ storageState: CASHIER_STATE });

  test('кассир не видит ни меню на кассе, ни кнопки «Удалить»', async ({ page }) => {
    await ensureShiftOpen(page);
    await openPosCatalog(page, 'casio');
    await expect(page.getByRole('button', { name: /Casio/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Действия с товаром' })).toHaveCount(0);

    await page.goto('/products');
    await expect(page.getByTestId('product-card').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Удалить' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Изменить' })).toHaveCount(0);
  });
});
