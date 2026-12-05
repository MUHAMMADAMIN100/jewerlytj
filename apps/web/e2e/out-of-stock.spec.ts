import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, CASHIER_STATE, OWNER_STATE, ownerApi } from './helpers';

/**
 * Раздел «Нет в наличии»: товары с остатком ноль и меньше. В меню рядом —
 * их число; у каждого товара кнопка «Оприходовать» — обычный приход на этот
 * товар. Видят оба, правила цены те же, что в «Приходе»: владельцу
 * подставляется прежняя, кассир вводит её сам, без неё не проводится.
 */

interface ProductRow {
  id: string;
  nameRu: string;
  stock: number;
}

interface PurchasePage {
  items: Array<{
    userName: string;
    supplier: string | null;
    items: Array<{ nameRu: string; quantity: number; unitCost: number }>;
  }>;
}

const stamp = Date.now().toString().slice(-6);
const created: string[] = [];
let categoryId = '';

async function makeProduct(name: string, stock: number): Promise<ProductRow> {
  const product = await ownerApi<ProductRow>('/products', {
    method: 'POST',
    body: { nameRu: name, price: 99_000, averageCost: 45_000, stock, categoryId },
  });
  created.push(product.id);
  return product;
}

const outOfStockCount = async () =>
  (await ownerApi<{ count: number }>('/products/out-of-stock/count')).count;

/** Открывает раздел так, как это делает человек: из меню. */
async function openFromMenu(page: Page, isPhone: boolean) {
  if (isPhone) {
    await page.goto('/products');
    await page.locator('nav').last().getByRole('button', { name: 'Ещё' }).click();
    const sheet = page.getByRole('dialog', { name: 'Ещё' });
    await sheet.getByRole('link', { name: /Нет в наличии/ }).click();
  } else {
    await page.goto('/products');
    await page.locator('aside nav a', { hasText: 'Нет в наличии' }).click();
  }
  await expect(page).toHaveURL(/\/out-of-stock$/);
  await expect(page.getByRole('heading', { name: 'Нет в наличии' })).toBeVisible();
}

const row = (page: Page, name: string) => page.locator('li', { hasText: name });

test.beforeAll(async () => {
  const category = await ownerApi<{ id: string }>('/categories', {
    method: 'POST',
    body: { nameRu: `ТЕСТ раздел ${stamp}` },
  });
  categoryId = category.id;
});

test.afterAll(async () => {
  for (const id of created) await ownerApi(`/products/${id}`, { method: 'DELETE' }).catch(() => {});
  if (categoryId) await ownerApi(`/categories/${categoryId}`, { method: 'DELETE' }).catch(() => {});
});

test.describe('Нет в наличии у владельца', () => {
  test.use({ storageState: OWNER_STATE });

  test('число в меню, только закончившиеся, приход убирает товар', async ({ page }, testInfo) => {
    const isPhone = testInfo.project.name === 'mobile';
    const empty = await makeProduct(`ТЕСТ закончился ${testInfo.project.name} ${stamp}`, 0);
    const inStock = await makeProduct(`ТЕСТ есть ${testInfo.project.name} ${stamp}`, 2);
    const before = await outOfStockCount();

    await openFromMenu(page, isPhone);
    // Число рядом с разделом — и в боковом меню, и в «Ещё».
    if (isPhone) {
      await page.locator('nav').last().getByRole('button', { name: 'Ещё' }).click();
      const sheet = page.getByRole('dialog', { name: 'Ещё' });
      const link = sheet.getByRole('link', { name: /Нет в наличии/ });
      await expect(link).toContainText(String(before));
      await page.keyboard.press('Escape');
    } else {
      await expect(page.locator('aside nav a', { hasText: 'Нет в наличии' })).toContainText(
        String(before),
      );
    }

    await page.getByRole('textbox', { name: 'Поиск' }).fill(stamp);
    await expect(row(page, empty.nameRu)).toBeVisible();
    await expect(row(page, inStock.nameRu)).toHaveCount(0);

    await row(page, empty.nameRu).getByRole('button', { name: /Оприходовать/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Оприходовать' });
    await expect(dialog.getByText(empty.nameRu)).toBeVisible();
    const quantity = dialog.getByLabel('Количество');
    await expect(quantity).toBeFocused();
    await expect(quantity).toHaveValue('1');
    // Владельцу — прежняя закупочная цена.
    await expect(dialog.getByLabel('Закупочная цена')).toHaveValue('450.00');

    await quantity.fill('3');
    // Поставщика, как и в «Приходе», не вводят.
    await expect(dialog.getByLabel(/Поставщик/)).toHaveCount(0);
    await expect(dialog).toContainText(/1\s350\.00/);
    await dialog.getByRole('button', { name: 'Провести' }).click();

    await expect(page.getByText(`Товар оприходован: ${empty.nameRu} · 3 шт.`)).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(row(page, empty.nameRu)).toHaveCount(0);
    if (!isPhone) {
      await expect(page.locator('aside nav a', { hasText: 'Нет в наличии' })).toContainText(
        before - 1 > 0 ? String(before - 1) : 'Нет в наличии',
      );
    }

    // Обычный приход: остаток 3, в «Приходе» — кто внёс, поставщика нет.
    const [after] = (
      await ownerApi<ProductRow[]>(`/products?search=${encodeURIComponent(empty.nameRu)}`)
    ).filter((item) => item.id === empty.id);
    expect(after?.stock).toBe(3);
    const recent = await ownerApi<PurchasePage>('/purchases?page=1&pageSize=10');
    const mine = recent.items.find((item) =>
      item.items.some((line) => line.nameRu === empty.nameRu),
    );
    expect(mine?.userName).toBe(ACCOUNTS.owner.name);
    expect(mine?.supplier).toBeNull();
    expect(mine?.items[0]).toMatchObject({ quantity: 3, unitCost: 45_000 });
  });

  test('закончившийся на другой кассе товар появляется сам, категория с числом', async ({
    page,
  }, testInfo) => {
    const name = `ТЕСТ закончится ${testInfo.project.name} ${stamp}`;
    const product = await makeProduct(name, 1);

    await page.goto('/out-of-stock');
    await page.getByRole('textbox', { name: 'Поиск' }).fill(stamp);
    await expect(row(page, name)).toHaveCount(0);

    // Последнюю штуку продали на другой кассе — приходит только событие
    // склада, и товар появляется в разделе без перезагрузки.
    const shift = await ownerApi<{ id: string } | null>('/shifts/current').catch(() => null);
    if (!shift?.id) await ownerApi('/shifts/open', { method: 'POST', body: { openingCash: 0 } });
    await ownerApi('/sales', {
      method: 'POST',
      body: {
        id: crypto.randomUUID(),
        items: [{ productId: product.id, quantity: 1, unitPrice: 99_000, discount: 0 }],
        orderDiscount: 0,
        payments: [{ method: 'CASH', amount: 99_000 }],
      },
    });
    await expect(row(page, name)).toBeVisible({ timeout: 10_000 });

    // Новый товар с нулевым остатком — тоже сразу.
    const fresh = await makeProduct(`ТЕСТ новый пустой ${testInfo.project.name} ${stamp}`, 0);
    await expect(row(page, fresh.nameRu)).toBeVisible({ timeout: 10_000 });

    // В выборе категории у неё — число таких товаров.
    await page.getByRole('combobox', { name: 'Категория' }).click();
    const option = page.getByRole('option', { name: new RegExp(`ТЕСТ раздел ${stamp}`) });
    await expect(option).toContainText(/· \d+/);
    await option.click();
    await expect(row(page, name)).toBeVisible();

    await page.getByRole('textbox', { name: 'Поиск' }).fill(`нет такого ${stamp}`);
    await expect(page.getByText('Ничего не найдено')).toBeVisible();
  });
});

test.describe('Нет в наличии у кассира', () => {
  test.use({ storageState: CASHIER_STATE });

  test('кассир приходует сам: цену вводит с накладной, без неё не проводится', async ({
    page,
  }, testInfo) => {
    const product = await makeProduct(`ТЕСТ кассир приходует ${testInfo.project.name} ${stamp}`, 0);

    await openFromMenu(page, testInfo.project.name === 'mobile');
    await page.getByRole('textbox', { name: 'Поиск' }).fill(product.nameRu);
    await row(page, product.nameRu).getByRole('button', { name: /Оприходовать/ }).click();

    const dialog = page.getByRole('dialog', { name: 'Оприходовать' });
    // Кассиру прежняя цена не подставляется.
    const cost = dialog.getByLabel('Закупочная цена');
    await expect(cost).toHaveValue('');

    await dialog.getByLabel('Количество').fill('0');
    await dialog.getByRole('button', { name: 'Провести' }).click();
    await expect(dialog.getByText('Укажите количество — от 1 до 100 000')).toBeVisible();
    await expect(dialog.getByText('Укажите закупочную цену')).toBeVisible();

    await dialog.getByLabel('Количество').fill('2');
    await cost.fill('500');
    // Enter в поле — то же, что «Провести».
    await cost.press('Enter');
    await expect(page.getByText(`Товар оприходован: ${product.nameRu} · 2 шт.`)).toBeVisible();
    await expect(row(page, product.nameRu)).toHaveCount(0);

    const recent = await ownerApi<PurchasePage>('/purchases?page=1&pageSize=10');
    const mine = recent.items.find((item) =>
      item.items.some((line) => line.nameRu === product.nameRu),
    );
    expect(mine?.userName).toBe(ACCOUNTS.cashier.name);
    expect(mine?.items[0]).toMatchObject({ quantity: 2, unitCost: 50_000 });
  });
});
