import { expect, test, type Page } from '@playwright/test';
import { fakeCameraLaunchOptions } from './fake-camera';
import { CASHIER_STATE, OWNER_STATE, ensureShiftOpen, openCart, waitForPos } from './helpers';

/**
 * Сканирование камерой телефона.
 *
 * Камера подменена видео со штрихкодом силиконового ремешка из наполнения базы, и
 * проверяется то, что видит кассир: писк, зелёная галочка, окно закрылось,
 * показан товар с ценой, и кнопкой «В корзину» он попадает в корзину.
 */

/** Заводской штрихкод силиконового ремешка из наполнения базы. */
const CABLE_BARCODE = '6941487210824';

test.use({
  launchOptions: fakeCameraLaunchOptions(CABLE_BARCODE),
  permissions: ['camera'],
});

/**
 * Записывает частоты всех прозвучавших сигналов: высокий — товар принят,
 * низкий — отказ.
 */
async function recordBeeps(page: Page) {
  await page.addInitScript(() => {
    const tones: number[] = [];
    (window as unknown as { __tones: number[] }).__tones = tones;
    const original = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (this: OscillatorNode, ...args) {
      tones.push(this.frequency.value);
      return original.apply(this, args);
    };
  });
}

function beeps(page: Page) {
  return page.evaluate(() => (window as unknown as { __tones: number[] }).__tones.slice());
}

async function openScanner(page: Page) {
  await page.locator('button:visible', { hasText: /^Сканировать$/ }).click();
}

const scannerView = (page: Page) => page.locator('[data-scan-state]');

test.describe('Камера на кассе', () => {
  test.use({ storageState: CASHIER_STATE });

  test('после скана пищит, закрывается и показывает товар — в корзину кладёт кнопка', async ({
    page,
  }, testInfo) => {
    await recordBeeps(page);
    await ensureShiftOpen(page);
    await page.goto('/');
    await waitForPos(page);

    const started = Date.now();
    await openScanner(page);
    // Зелёная галочка видна, пока окно закрывается.
    await expect(scannerView(page).getByRole('status')).toHaveText('Код считан');
    await expect(scannerView(page)).toBeHidden();
    const firstScanMs = Date.now() - started;

    // Товар не в корзине, а в окне — с ценой.
    const card = page.getByRole('dialog', { name: 'Товар', exact: true });
    await expect(card.getByText('Ремешок силиконовый 20 мм чёрный')).toBeVisible();
    await expect(card.getByText('25.00')).toBeVisible();
    expect(await beeps(page)).toEqual([2400]);

    await card.getByRole('button', { name: 'В корзину' }).click();
    await expect(card).toBeHidden();
    // Корзины на телефоне не видно — уведомление говорит, что в неё попало.
    if (testInfo.project.name === 'mobile') {
      await expect(
        page.getByText('Добавлено: Ремешок силиконовый 20 мм чёрный · 25.00'),
      ).toBeVisible();
    }

    // Второй скан того же товара: камера ещё не остыла и открывается сразу.
    const again = Date.now();
    await openScanner(page);
    await expect(scannerView(page)).toBeHidden();
    const secondScanMs = Date.now() - again;
    await expect(card.getByText('Уже в корзине')).toBeVisible();
    await card.getByRole('button', { name: 'В корзину' }).click();

    console.log(`скан камерой: первый ${firstScanMs} мс, повторный ${secondScanMs} мс`);

    await openCart(page);
    await expect(page.getByText('25.00 × 2')).toBeVisible();
    await page.getByRole('button', { name: 'Очистить' }).click();
  });

  test('«Закрыть» в окне товара оставляет корзину пустой', async ({ page }) => {
    await ensureShiftOpen(page);
    await page.goto('/');
    await waitForPos(page);

    await openScanner(page);
    const card = page.getByRole('dialog', { name: 'Товар', exact: true });
    await expect(card.getByText('Ремешок силиконовый 20 мм чёрный')).toBeVisible({
      timeout: 15_000,
    });
    await card.getByRole('button', { name: 'Закрыть', exact: true }).click();
    await expect(card).toBeHidden();

    await openCart(page);
    await expect(page.getByText('Корзина пуста')).toBeVisible();
  });

  test('неизвестный код: низкий сигнал, причина видна, камера остаётся открытой', async ({ page }) => {
    await recordBeeps(page);
    await ensureShiftOpen(page);
    // Сервер отвечает «не найден» на код из видео — как на любой код,
    // которого нет в базе.
    await page.route(`**/products/barcode/${CABLE_BARCODE}`, (route) =>
      route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: 404, message: 'Товар не найден' }),
      }),
    );
    await page.goto('/');
    await waitForPos(page);

    await openScanner(page);
    await expect(scannerView(page).getByRole('alert')).toHaveText(
      `Товар не найден: ${CABLE_BARCODE}`,
    );
    expect(await beeps(page)).toEqual([330, 330]);

    // Камера продолжает работать, а тот же код не пищит заново каждый кадр.
    await page.waitForTimeout(1200);
    await expect(scannerView(page)).toBeVisible();
    expect(await beeps(page)).toEqual([330, 330]);

    await page.getByRole('button', { name: 'Закрыть' }).last().click();
    await expect(scannerView(page)).toBeHidden();
  });
});

test.describe('Камера в карточке товара', () => {
  test.use({ storageState: OWNER_STATE });

  test('заполняет штрихкод, закрывается и переводит к названию', async ({ page }) => {
    await recordBeeps(page);
    await page.goto('/products');
    await page.getByRole('button', { name: /Новый товар/ }).click();

    const dialog = page.getByRole('dialog').filter({ hasText: 'Новый товар' });
    await page.getByRole('button', { name: 'Сканировать штрихкод' }).click();
    await expect(scannerView(page)).toBeHidden({ timeout: 15_000 });

    await expect(dialog.getByLabel('Штрихкод', { exact: true })).toHaveValue(CABLE_BARCODE);
    await expect(dialog.getByLabel('Название', { exact: true })).toBeFocused();
    // Код уже заведён — форма сразу об этом говорит.
    await expect(dialog.getByRole('alert')).toContainText('Такой товар уже есть');
    expect(await beeps(page)).toEqual([2400]);
  });
});
