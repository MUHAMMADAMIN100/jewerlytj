import { expect, test, type Page } from '@playwright/test';
import {
  CASHIER_STATE,
  OWNER_STATE,
  ensureShiftOpen,
  ensureStock,
  openCart,
  openCatalog,
  ownerApi,
  waitForPos,
} from './helpers';

/**
 * Работа с внешним сканером штрихкодов.
 *
 * Такой сканер прикидывается клавиатурой: «печатает» код и жмёт Enter.
 * Отличается от человека только скоростью — между символами проходит
 * несколько миллисекунд. Здесь это воспроизводится набором без задержки.
 *
 * Скан товар в корзину сам не кладёт: открывается окно с ценой, и кассир
 * решает — «В корзину» или «Закрыть». Так можно просто узнать цену.
 */
test.use({ storageState: CASHIER_STATE });

/** Заводской штрихкод силиконового ремешка из наполнения базы. */
const CABLE_BARCODE = '6941487210824';
const CABLE = 'Ремешок силиконовый 20 мм чёрный';
const NAPKIN = 'Салфетка для часов микрофибра';

/**
 * Убирает фокус с любого поля.
 *
 * Раньше для этого делался клик по углу экрана, но на телефоне он попадал
 * то в прокручиваемый список, то в плавающую кнопку, и тест падал через
 * раз. Снятие фокуса напрямую делает то же самое и всегда одинаково.
 */
async function blur(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

async function scan(page: Page, barcode: string) {
  // Задержка ноль: именно скорость отличает сканер от человека, и обработчик
  // опирается на неё.
  await page.keyboard.type(barcode, { delay: 0 });
  await page.keyboard.press('Enter');
}

/** Окно найденного товара. */
const scannedCard = (page: Page) => page.getByRole('dialog', { name: 'Товар', exact: true });

async function barcodeOf(name: string): Promise<string> {
  const found = await ownerApi<Array<{ nameRu: string; barcode: string }>>(
    `/products?search=${encodeURIComponent(name)}`,
  );
  const product = found.find((item) => item.nameRu === name);
  if (!product) throw new Error(`Товар «${name}» не найден`);
  return product.barcode;
}

async function openPos(page: Page) {
  await ensureShiftOpen(page);
  await page.goto('/');
  await waitForPos(page);
}

/** Корзина пуста — на телефоне она на своей вкладке. */
async function expectEmptyCart(page: Page) {
  await openCart(page);
  await expect(page.getByText('Корзина пуста')).toBeVisible();
  await openCatalog(page);
}

test.describe('Внешний сканер', () => {
  test.beforeAll(async () => {
    await ensureStock(CABLE);
  });

  test('показывает товар с ценой, а в корзину не кладёт сам', async ({ page }) => {
    await openPos(page);

    // Курсор нигде не стоит — сканер должен сработать всё равно.
    await blur(page);
    await scan(page, CABLE_BARCODE);

    const card = scannedCard(page);
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card.getByText(CABLE)).toBeVisible();
    await expect(card.getByText('25.00')).toBeVisible();
    await expect(card.getByText('Остаток')).toBeVisible();
    // Фокус на «В корзину»: у компьютера со сканером хватает Enter.
    await expect(card.getByRole('button', { name: 'В корзину' })).toBeFocused();

    // Только посмотрели цену — корзина не изменилась.
    await card.getByRole('button', { name: 'Закрыть', exact: true }).click();
    await expect(card).toBeHidden();
    await expectEmptyCart(page);
  });

  test('«В корзину» кладёт товар, повторный скан показывает, сколько уже в корзине', async ({
    page,
  }) => {
    await openPos(page);

    await blur(page);
    await scan(page, CABLE_BARCODE);
    const card = scannedCard(page);
    await expect(card.getByText(CABLE)).toBeVisible({ timeout: 15_000 });
    await expect(card.getByText('Уже в корзине')).toBeHidden();
    await card.getByRole('button', { name: 'В корзину' }).click();
    await expect(card).toBeHidden();

    await page.waitForTimeout(400);
    await blur(page);
    await scan(page, CABLE_BARCODE);
    await expect(card.getByText('Уже в корзине')).toBeVisible({ timeout: 15_000 });
    await expect(card.getByText('1 шт.', { exact: true })).toBeVisible();
    // «Добавлено» о прошлом товаре (оно есть на телефоне) не висит поверх
    // нового окна и не закрывает цену.
    await expect(page.getByRole('status').filter({ hasText: 'Добавлено' })).toHaveCount(0);
    // Enter — то же, что «В корзину»: фокус стоит на ней.
    await page.keyboard.press('Enter');
    await expect(card).toBeHidden();

    await openCart(page);
    // Одна строка с количеством два, а не две строки по одной.
    await expect(page.getByText(CABLE).first()).toBeVisible();
    await expect(page.getByText('25.00 × 2')).toBeVisible();

    await page.getByRole('button', { name: 'Очистить' }).click();
  });

  test('новый скан при открытом окне показывает другой товар', async ({ page }) => {
    const napkinBarcode = await barcodeOf(NAPKIN);
    await openPos(page);

    await blur(page);
    await scan(page, CABLE_BARCODE);
    const card = scannedCard(page);
    await expect(card.getByText(CABLE)).toBeVisible({ timeout: 15_000 });

    // Окно не закрывали — сразу сканируют следующий товар. Enter сканера не
    // должен нажать «В корзину» у прежнего.
    await scan(page, napkinBarcode);
    await expect(card.getByText(NAPKIN)).toBeVisible({ timeout: 15_000 });
    await expect(card.getByText(CABLE)).toBeHidden();
    await expect(card.getByText('15.00')).toBeVisible();

    await card.getByRole('button', { name: 'В корзину' }).click();
    await openCart(page);
    // В корзине одна салфетка: ремешок, показанный первым, туда не попал.
    const lines = page.getByTestId('cart-item');
    await expect(lines).toHaveCount(1);
    await expect(lines.first()).toContainText(NAPKIN);

    await page.getByRole('button', { name: 'Очистить' }).click();
  });

  test('неизвестный код показывает понятное сообщение', async ({ page }) => {
    await openPos(page);

    await blur(page);
    // Валидный по форме EAN-13, которого нет в базе.
    await scan(page, '4600051000057');

    await expect(page.getByRole('status').filter({ hasText: 'не найден' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(scannedCard(page)).toBeHidden();
  });

  test('обычный ввод в поле поиска не принимается за сканирование', async ({ page }) => {
    await openPos(page);

    const search = page.getByRole('textbox', { name: 'Поиск' }).first();
    await expect(search).toBeVisible();

    // Человек печатает медленно: обработчик сканера не должен вмешиваться, а
    // текст обязан остаться в поле.
    await search.click();
    await search.pressSequentially('ремешок', { delay: 120 });

    await expect(search).toHaveValue('ремешок');
  });
});

test.describe('Внешний сканер у владельца', () => {
  test.use({ storageState: OWNER_STATE });

  test('код в поле формы товара на кассе не открывает окно товара', async ({ page }) => {
    await openPos(page);

    // Владелец правит салфетку прямо с кассы и сканирует в поле штрихкода код
    // ремешка — товара, который есть в базе: касса без защиты открыла бы
    // окно с ремешком поверх формы.
    await page.getByRole('textbox', { name: 'Поиск' }).first().fill(NAPKIN);
    await page.getByTestId('product-row-menu').first().click();
    await page.getByRole('menuitem', { name: 'Изменить' }).click();

    const form = page.getByRole('dialog', { name: 'Изменить товар' });
    await expect(form.getByLabel('Название', { exact: true })).toHaveValue(NAPKIN);
    const barcode = form.getByLabel('Штрихкод', { exact: true });
    await barcode.fill('');
    await barcode.focus();
    await scan(page, CABLE_BARCODE);

    // Код — в поле, форма сама предупреждает о занятом коде, окна товара нет.
    await expect(barcode).toHaveValue(CABLE_BARCODE);
    await expect(form.getByRole('alert').filter({ hasText: 'Такой товар уже есть' })).toBeVisible({
      timeout: 15_000,
    });
    await page.waitForTimeout(800);
    await expect(scannedCard(page)).toBeHidden();
    await expect(form).toBeVisible();

    await form.getByRole('button', { name: 'Отмена' }).click();
  });
});
