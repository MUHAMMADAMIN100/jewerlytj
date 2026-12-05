import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, CASHIER_STATE, OWNER_STATE, ownerApi } from './helpers';

/**
 * Приход вносит и кассир — с закупочной ценой из накладной. Модель, которой
 * ещё нет в базе, он заводит прямо из прихода, вместе с новым брендом. Без
 * цены приход у кассира не проводится: ноль занизил бы себестоимость.
 *
 * И у нового товара в форме сразу остаток 1, а минимальный остаток — порог
 * из настроек (в магазине он ноль).
 */

interface ProductRow {
  id: string;
  nameRu: string;
  stock: number;
  averageCost: number;
  categoryId: string | null;
  categoryNameRu: string | null;
}

interface CategoryRow {
  id: string;
  nameRu: string;
}

interface PurchasePage {
  items: Array<{
    id: string;
    userName: string;
    items: Array<{ nameRu: string; quantity: number }>;
  }>;
}

/** Окно с заголовком — их здесь бывает три одно над другим. */
const dialogNamed = (page: Page, name: string) =>
  page.getByRole('dialog', { name, exact: true });

async function openNewPurchase(page: Page) {
  await page.goto('/purchases');
  await expect(page.getByRole('heading', { name: 'Приход товара' })).toBeVisible();
  await page.getByRole('button', { name: /Новый приход/ }).click();
  return dialogNamed(page, 'Новый приход');
}

test.describe('Приход от кассира', () => {
  test.use({ storageState: CASHIER_STATE });

  const stamp = Date.now().toString().slice(-6);
  const productName = `ТЕСТ модель e2e ${stamp}`;
  const brandName = `ТЕСТ бренд e2e ${stamp}`;

  test.afterAll(async () => {
    // Товар — в архив, категорию — удалить: каталог остаётся прежним.
    const found = await ownerApi<ProductRow[]>(
      `/products?search=${encodeURIComponent(productName)}`,
    );
    for (const product of found.filter((item) => item.nameRu === productName)) {
      await ownerApi(`/products/${product.id}`, { method: 'DELETE' });
    }
    const categories = await ownerApi<CategoryRow[]>('/categories');
    for (const category of categories.filter((item) => item.nameRu === brandName)) {
      await ownerApi(`/categories/${category.id}`, { method: 'DELETE' });
    }
  });

  test('заводит новую модель и бренд прямо из прихода, цену вводит с накладной', async ({
    page,
  }) => {
    const purchase = await openNewPurchase(page);
    // Поставщика и примечания владелец попросил убрать из формы.
    await expect(purchase.getByLabel('Поставщик')).toHaveCount(0);
    await expect(purchase.getByLabel('Примечание')).toHaveCount(0);
    await purchase.getByRole('button', { name: 'Позиция', exact: true }).click();

    const picker = dialogNamed(page, 'Позиция');
    // Курсор сразу в поиске — USB-сканер печатает код прямо туда.
    await expect(picker.getByRole('textbox', { name: 'Поиск' })).toBeFocused();
    await picker.getByRole('button', { name: 'Новый товар' }).click();

    const form = dialogNamed(page, 'Новый товар');
    await expect(form).toBeVisible();
    await expect(form.getByLabel('Штрихкод', { exact: true })).toBeFocused();
    // Количество и закупочную цену даёт строка прихода — в форме их нет.
    await expect(form.getByLabel('Остаток', { exact: true })).toHaveCount(0);
    await expect(form.getByLabel('Закупочная цена', { exact: true })).toHaveCount(0);
    await expect(form.getByLabel('Цена продажи', { exact: true })).toBeVisible();

    await form.getByLabel('Название', { exact: true }).fill(productName);
    await form.getByRole('button', { name: 'Новая категория' }).click();
    const categoryInput = form.getByLabel('Новая категория', { exact: true });
    await categoryInput.fill(brandName);
    await categoryInput.press('Enter');
    await expect(page.getByText('Категория создана')).toBeVisible();
    await expect(form.getByRole('combobox', { name: 'Категория' })).toContainText(brandName);

    await form.getByLabel('Цена продажи', { exact: true }).fill('1500');
    await form.getByRole('button', { name: 'Сохранить' }).click();

    // Новый товар сразу встал строкой прихода, окна выбора закрылись.
    await expect(form).toBeHidden();
    await expect(picker).toBeHidden();
    await expect(purchase.getByText(productName)).toBeVisible();

    await purchase.getByLabel('Количество').fill('3');
    // Цены прежней у нового товара нет — поле пустое, и без цены не проводится.
    await expect(purchase.getByLabel('Закупочная цена')).toHaveValue('');
    await purchase.getByRole('button', { name: 'Провести' }).click();
    await expect(purchase.getByRole('alert')).toHaveText('Укажите закупочную цену');
    await expect(purchase).toBeVisible();

    await purchase.getByLabel('Закупочная цена').fill('700');
    await expect(purchase.getByRole('alert')).toHaveCount(0);
    await purchase.getByRole('button', { name: 'Провести' }).click();
    await expect(page.getByText('Товар оприходован')).toBeVisible({ timeout: 15_000 });
    await expect(purchase).toBeHidden();

    // В списке — кто внёс; цены и суммы кассиру видны.
    const card = page.locator('li', { hasText: productName }).first();
    // Поставщика не вводили — в строке только дата, кто внёс и сколько штук.
    await expect(card.getByText(/Записал:/)).toHaveText(
      new RegExp(`^\\d{2}\\.\\d{2}\\.\\d{4} · Записал: ${ACCOUNTS.cashier.name} · 3 шт\\.$`),
    );
    await expect(card).toContainText('3 × 700.00');
    // Сумма с разделителем разрядов — любым пробелом.
    await expect(card).toContainText(/2\s100\.00/);

    // На складе — три штуки, закупочная цена — из накладной, бренд — новый.
    const [product] = (
      await ownerApi<ProductRow[]>(`/products?search=${encodeURIComponent(productName)}`)
    ).filter((item) => item.nameRu === productName);
    expect(product?.stock).toBe(3);
    expect(product?.averageCost).toBe(70_000);
    expect(product?.categoryNameRu).toBe(brandName);

    // Владелец видит приход кассира с его именем.
    const recent = await ownerApi<PurchasePage>('/purchases?page=1&pageSize=10');
    const mine = recent.items.find((item) =>
      item.items.some((line) => line.nameRu === productName),
    );
    expect(mine?.userName).toBe(ACCOUNTS.cashier.name);
  });

  test('код уже заведённого товара добавляет его строкой, а не второй товар', async ({ page }) => {
    const purchase = await openNewPurchase(page);
    await purchase.getByRole('button', { name: 'Позиция', exact: true }).click();
    await dialogNamed(page, 'Позиция').getByRole('button', { name: 'Новый товар' }).click();

    const form = dialogNamed(page, 'Новый товар');
    const barcode = form.getByLabel('Штрихкод', { exact: true });
    await expect(barcode).toBeFocused();
    // USB-сканер печатает заводской код силиконового ремешка и жмёт Enter.
    await page.keyboard.type('6941487210824', { delay: 0 });
    await page.keyboard.press('Enter');

    const warning = form.getByRole('alert').filter({ hasText: 'Такой товар уже есть' });
    await expect(warning).toBeVisible({ timeout: 15_000 });
    await warning.getByRole('button', { name: 'В приход' }).click();

    await expect(form).toBeHidden();
    await expect(purchase.getByText('Ремешок силиконовый 20 мм чёрный')).toBeVisible();
    // Кассиру прежняя закупочная цена не подставляется — он вводит её сам.
    await expect(purchase.getByLabel('Закупочная цена')).toHaveValue('');

    await purchase.getByRole('button', { name: 'Закрыть окно' }).click();
    await expect(purchase).toBeHidden();
  });
});

test.describe('Новый товар у владельца', () => {
  test.use({ storageState: OWNER_STATE });

  test('остаток сразу 1, минимальный — порог из настроек, оба можно поменять', async ({
    page,
  }) => {
    const settings = await ownerApi<{ lowStockThreshold: number }>('/settings');

    await page.goto('/products');
    await page.getByRole('button', { name: /Новый товар/ }).click();
    const form = dialogNamed(page, 'Новый товар');

    const stock = form.getByLabel('Остаток', { exact: true });
    const minStock = form.getByLabel('Минимальный остаток', { exact: true });
    await expect(stock).toHaveValue('1');
    await expect(minStock).toHaveValue(String(settings.lowStockThreshold));
    await expect(form.getByLabel('Закупочная цена', { exact: true })).toBeVisible();

    await stock.fill('4');
    await minStock.fill('2');
    await expect(stock).toHaveValue('4');
    await expect(minStock).toHaveValue('2');

    await form.getByRole('button', { name: 'Отмена' }).click();
    await expect(form).toBeHidden();
  });

  test('приход владельца: «Новый товар» есть и у него, цена подставляется как раньше', async ({
    page,
  }) => {
    const purchase = await openNewPurchase(page);
    await purchase.getByRole('button', { name: 'Позиция', exact: true }).click();
    const picker = dialogNamed(page, 'Позиция');
    await expect(picker.getByRole('button', { name: 'Новый товар' })).toBeVisible();

    await picker.getByRole('textbox', { name: 'Поиск' }).fill('шкатулка');
    await picker.getByRole('button', { name: /Шкатулка для часов/ }).first().click();
    // Владельцу прежняя закупочная цена подставляется, и ноль ему не запрещён.
    await expect(purchase.getByLabel('Закупочная цена')).not.toHaveValue('');

    await purchase.getByRole('button', { name: 'Закрыть окно' }).click();
  });
});
