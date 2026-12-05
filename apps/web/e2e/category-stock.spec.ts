import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { CategoryDto, CategoryStockDto, ProductDto } from '@chrono/shared';
import { CASHIER_STATE, OWNER_STATE, ensureShiftOpen, ownerApi } from './helpers';

/**
 * Остатки по категориям в «Товарах».
 *
 * Рядом с категорией — сколько в ней товаров и сколько их штук осталось:
 * «Парфюм · 41 · 68 шт.». Так же у «Все категории» (весь магазин) и у «Без
 * категории». Архив не считается, остаток ниже нуля — ноль, как «Нет в
 * наличии» в строке. Цифры меняются сами после продажи на любой кассе.
 */

/** Категории и товары проверки: после неё убираются. */
const created = { categories: [] as string[], products: [] as string[] };

async function categoryWith(name: string, stocks: number[]) {
  const category = await ownerApi<CategoryDto>('/categories', {
    method: 'POST',
    body: { nameRu: name },
  });
  created.categories.push(category.id);
  const products: ProductDto[] = [];
  for (const [index, stock] of stocks.entries()) {
    const product = await ownerApi<ProductDto>('/products', {
      method: 'POST',
      body: { nameRu: `${name} — товар ${index + 1}`, price: 1000, stock, categoryId: category.id },
    });
    created.products.push(product.id);
    products.push(product);
  }
  return { category, products };
}

const tagged = (name: string) => `${name} ${Date.now().toString().slice(-6)}`;
const categoryField = (page: Page) => page.getByRole('combobox', { name: 'Категория' });

/** Открывает «Товары» и дожидается сводки: без неё у категорий только число товаров. */
async function openProducts(page: Page) {
  const summary = page.waitForResponse((response) =>
    response.url().endsWith('/api/categories/stock'),
  );
  await page.goto('/products');
  await summary;
  await expect(categoryField(page)).toContainText('шт.');
}

test.describe('Остатки по категориям', () => {
  test.use({ storageState: OWNER_STATE });

  test.afterEach(async () => {
    for (const id of created.products.splice(0)) {
      await ownerApi(`/products/${id}`, { method: 'DELETE' }).catch(() => {});
    }
    for (const id of created.categories.splice(0)) {
      await ownerApi(`/categories/${id}`, { method: 'DELETE' }).catch(() => {});
    }
  });

  test('у категории — число товаров и сумма их остатков', async ({ page }) => {
    const name = tagged('Сводка e2e');
    await categoryWith(name, [2, 5]);
    await openProducts(page);

    await categoryField(page).click();
    const option = page.getByRole('option', { name: new RegExp(name) });
    await expect(option).toContainText(`${name}`);
    await expect(option).toContainText('· 2 · 7 шт.');

    // «Все категории» и «Без категории» — по той же сводке, что и сервер.
    const rows = await ownerApi<CategoryStockDto[]>('/categories/stock');
    const total = rows.reduce(
      (sum, row) => ({
        products: sum.products + row.productCount,
        stock: sum.stock + row.stockTotal,
      }),
      { products: 0, stock: 0 },
    );
    const loose = rows.find((row) => row.categoryId === null)!;
    await expect(page.getByRole('option', { name: /Все категории/ })).toContainText(
      `· ${total.products} · ${total.stock} шт.`,
    );
    await expect(page.getByRole('option', { name: /Без категории/ })).toContainText(
      `· ${loose.productCount} · ${loose.stockTotal} шт.`,
    );

    // Выбранная категория показывает свои цифры в самом поле.
    await option.click();
    await expect(categoryField(page)).toContainText(name);
    await expect(categoryField(page)).toContainText('· 2 · 7 шт.');
    await expect(page.getByTestId('product-card')).toHaveCount(2);
  });

  test('после продажи сумма меняется сама, без перезагрузки', async ({ page }) => {
    await ensureShiftOpen(page);
    const name = tagged('Сводка продажа e2e');
    const { products } = await categoryWith(name, [2, 5]);
    await openProducts(page);
    await categoryField(page).click();
    await page.getByRole('option', { name: new RegExp(name) }).click();
    await expect(categoryField(page)).toContainText('· 2 · 7 шт.');

    // Продажа на «другой кассе» — прямо через сервер.
    const sold = products[1]!;
    await ownerApi('/sales', {
      method: 'POST',
      body: {
        id: randomUUID(),
        items: [{ productId: sold.id, quantity: 3, unitPrice: sold.price, discount: 0 }],
        orderDiscount: 0,
        payments: [{ method: 'CASH', amount: sold.price * 3 }],
      },
    });
    await expect(categoryField(page)).toContainText('· 2 · 4 шт.');

    // Продали больше, чем числилось: товар «нет в наличии», в сумме — ноль.
    const oversold = products[0]!;
    await ownerApi('/sales', {
      method: 'POST',
      body: {
        id: randomUUID(),
        items: [{ productId: oversold.id, quantity: 3, unitPrice: oversold.price, discount: 0 }],
        orderDiscount: 0,
        payments: [{ method: 'CASH', amount: oversold.price * 3 }],
      },
    });
    await expect(categoryField(page)).toContainText('· 2 · 2 шт.');
  });

  test('длинное название сокращается, а цифры видны целиком', async ({ page }) => {
    const name = tagged('Ремешки кожаные мужские и женские для часов с застёжкой');
    await categoryWith(name, [12]);
    await openProducts(page);
    await categoryField(page).click();
    await page.getByRole('option', { name: new RegExp(name.slice(0, 20)) }).click();

    const field = categoryField(page);
    await expect(field).toContainText('· 1 · 12 шт.');
    const fit = await field.evaluate((trigger) => {
      const box = trigger.getBoundingClientRect();
      // Название и цифры — две части одной строки внутри поля.
      const label = trigger.querySelector<HTMLElement>('span.flex > span.truncate');
      const hint = trigger.querySelector<HTMLElement>('span.flex > span.nums');
      return {
        labelCut: label!.scrollWidth > label!.clientWidth,
        hintInside: hint!.getBoundingClientRect().right <= box.right,
        hintWhole: hint!.scrollWidth <= hint!.clientWidth,
      };
    });
    expect(fit.labelCut, 'название сокращено многоточием').toBe(true);
    expect(fit.hintInside && fit.hintWhole, 'цифры видны целиком').toBe(true);
  });
});

test.describe('Остатки по категориям — кассир', () => {
  test.use({ storageState: CASHIER_STATE });

  test('кассир видит те же цифры', async ({ page }) => {
    const name = tagged('Сводка кассир e2e');
    const { category, products } = await categoryWith(name, [4]);
    await openProducts(page);
    await categoryField(page).click();
    await expect(page.getByRole('option', { name: new RegExp(name) })).toContainText(
      '· 1 · 4 шт.',
    );
    await page.keyboard.press('Escape');
    await ownerApi(`/products/${products[0]!.id}`, { method: 'DELETE' });
    await ownerApi(`/categories/${category.id}`, { method: 'DELETE' });
    created.products.length = 0;
    created.categories.length = 0;
  });
});
