import { expect, test, type Page } from '@playwright/test';
import { OWNER_STATE } from './helpers';

/**
 * Вёрстка форм и страниц.
 *
 * Проверяются два дефекта, которые видно только глазами и которые легко
 * вернуть случайной правкой класса:
 *
 * — кнопки в подвале формы прилипали к нижнему краю окна, потому что отступ
 *   задавался выступом экрана телефона, а он почти везде равен нулю;
 * — страница товаров ехала вбок, потому что подписи кнопок на карточке
 *   появлялись по ширине окна, а не по ширине самой карточки.
 */
test.use({ storageState: OWNER_STATE });

/** Нижний отступ подвала открытой формы, в пикселях. */
async function footerPadding(page: Page): Promise<number> {
  const footer = page.getByRole('dialog').last().locator('> div').last();
  return footer.evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom));
}

/** Насколько страница шире окна. Должно быть ноль. */
async function pageOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

test.describe('Отступы в формах', () => {
  test('боковая панель не уезжает при прокрутке длинной страницы', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Боковая панель есть только на компьютере');
    await page.goto('/sales');
    await expect(page.getByRole('button', { name: /Чек №/ }).first()).toBeVisible();

    await page.mouse.move(800, 450);
    await page.mouse.wheel(0, 5000);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);

    // Панель на всю высоту окна и прижата к верху — меню и профиль на месте.
    const box = await page.locator('aside').boundingBox();
    const height = page.viewportSize()!.height;
    expect(Math.round(box!.y)).toBe(0);
    expect(Math.round(box!.y + box!.height)).toBe(height);
    await expect(page.getByRole('link', { name: 'Настройки' })).toBeInViewport();
  });

  test('кнопки формы товара не прилипают к нижнему краю', async ({ page }) => {
    await page.goto('/products');
    await page.getByRole('heading', { name: 'Товары' }).waitFor();
    await page.getByRole('button', { name: /Новый товар/ }).click();
    await page.getByRole('dialog').waitFor();

    expect(await footerPadding(page)).toBeGreaterThanOrEqual(12);
  });

  test('кнопка накладной не прилипает к нижнему краю', async ({ page }) => {
    await page.goto('/purchases');
    await page.getByRole('heading', { name: 'Приход товара' }).waitFor();
    await page.getByRole('button', { name: /Новый приход/ }).click();
    await page.getByRole('dialog').waitFor();

    expect(await footerPadding(page)).toBeGreaterThanOrEqual(12);
  });

  test('форма сотрудника тоже с отступом', async ({ page }) => {
    await page.goto('/settings/employees');
    await page.getByRole('heading', { name: 'Настройки' }).waitFor();
    await page.getByRole('button', { name: /^Добавить$/ }).click();
    await page.getByRole('dialog').waitFor();

    expect(await footerPadding(page)).toBeGreaterThanOrEqual(12);
  });
});

test.describe('Страницы не едут вбок', () => {
  for (const path of [
    '/',
    '/products',
    '/out-of-stock',
    '/purchases',
    '/sales',
    '/reports',
    '/settings',
    '/settings/store',
    '/settings/employees',
    '/shift',
  ]) {
    test(`${path} без горизонтальной прокрутки`, async ({ page }) => {
      await page.goto(path);
      // Данные приходят с сервера и меняют ширину содержимого, поэтому
      // проверять надо после того, как страница устоялась.
      await page.waitForTimeout(1500);

      expect(await pageOverflow(page), `страница ${path} шире окна`).toBe(0);
    });
  }
});
