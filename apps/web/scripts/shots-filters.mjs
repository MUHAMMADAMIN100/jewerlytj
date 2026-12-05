/**
 * Снимки и проверка фильтров: категория на товарах, период и способ оплаты
 * в истории продаж, отчёты попарно, форма товара без артикула.
 *
 * Запуск: node scripts/shots-filters.mjs [папка]
 * Нужны запущенные API (порт 3010) и сайт (порт 5195).
 */
import { chromium, devices, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = process.argv[2] ?? 'screenshots/filters';
const BASE = 'http://localhost:5195';
mkdirSync(OUT, { recursive: true });

const owner = await (
  await fetch('http://localhost:3010/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: 'admin', password: 'admin12345' }),
  })
).json();

const browser = await chromium.launch();
const errors = [];
let failed = 0;

for (const [tag, device, theme] of [
  ['desktop-dark', { viewport: { width: 1440, height: 900 } }, 'dark'],
  ['wide-dark', { viewport: { width: 1920, height: 1080 } }, 'dark'],
  ['phone-light', devices['Pixel 7'], 'light'],
]) {
  const context = await browser.newContext({ ...device, locale: 'ru-RU', reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(`${tag}: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${tag}: ${message.text()}`);
  });
  await page.addInitScript(
    ({ tokens, theme }) => {
      localStorage.setItem('chrono.theme', theme);
      localStorage.setItem('chrono.accessToken', tokens.accessToken);
      localStorage.setItem('chrono.refreshToken', tokens.refreshToken);
      localStorage.setItem('chrono.user', JSON.stringify(tokens.user));
    },
    { tokens: owner, theme },
  );
  const shot = async (name, fullPage = false) => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${tag}-${name}.png`, fullPage });
  };
  const step = async (name, run) => {
    try {
      await run();
      console.log(`  ok   ${tag} ${name}`);
    } catch (error) {
      failed += 1;
      // VERBOSE=1 — полный текст ошибки: что ждали и что увидели.
      const lines = error.message.split('\n').slice(0, process.env.VERBOSE ? 10 : 1);
      console.log(`  FAIL ${tag} ${name}: ${lines.join(' | ')}`);
      await page.screenshot({ path: `${OUT}/${tag}-${name}-FAIL.png` }).catch(() => {});
      await page.keyboard.press('Escape').catch(() => {});
    }
  };
  const settled = () =>
    expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });

  if (tag !== 'wide-dark') {
    await step('products-category', async () => {
      await page.goto(`${BASE}/products`);
      await page.getByTestId('product-card').first().waitFor();
      const select = page.getByRole('combobox', { name: 'Категория' });
      await expect(select).toHaveText(/Все категории/);
      await select.click();
      await shot('products-select-open');
      await page.getByRole('option', { name: 'Без категории' }).click();
      await settled();
      await expect(page.getByTestId('product-card').first()).toBeVisible();
      await shot('products-no-category');
      await select.click();
      await page.getByRole('option', { name: /^Casio/ }).click();
      await settled();
      const names = await page.getByTestId('product-card').allInnerTexts();
      if (!names.every((text) => /Casio|casio/.test(text)))
        throw new Error(`не только Casio: ${names.length}`);
    });

    await step('product-form-no-sku', async () => {
      await page.getByRole('button', { name: /Новый товар/ }).click();
      const form = page.getByRole('dialog');
      await expect(form.getByLabel('Название', { exact: true })).toBeVisible();
      await expect(form.getByText('Артикул')).toHaveCount(0);
      await shot('product-form');
      await page.keyboard.press('Escape');
    });
  }

  await step('sales-filters', async () => {
    await page.goto(`${BASE}/sales`);
    const summary = page.getByTestId('sales-summary');
    await expect(summary).toContainText(/Найдено: \d+/, { timeout: 15_000 });
    // Итог запоминается, когда загружен и список: приписка «показаны
    // последние N» зависит от него.
    await page.getByRole('button', { name: /Чек №/ }).first().waitFor();
    await settled();
    await shot('sales-default');
    const all = (await summary.textContent()) ?? '';

    await page
      .getByRole('group', { name: 'Оплата' })
      .getByRole('button', { name: 'В долг' })
      .click();
    await expect(summary).not.toHaveText(all, { timeout: 15_000 });
    await settled();
    const rows = page.getByRole('button', { name: /Чек №/ });
    const count = await rows.count();
    for (let index = 0; index < Math.min(count, 10); index += 1) {
      await expect(rows.nth(index)).toContainText('В долг');
    }
    await shot('sales-debt');

    await page
      .getByRole('group', { name: 'Оплата' })
      .getByRole('button', { name: 'Безналичный' })
      .click();
    const banks = page.getByRole('group', { name: 'Куда пришли деньги?' });
    await banks.getByRole('button', { name: 'Alif' }).click();
    await settled();
    await shot('sales-alif');

    await page
      .getByRole('group', { name: 'Период' })
      .getByRole('button', { name: 'Свой период' })
      .click();
    await expect(page.getByLabel('С', { exact: true })).toBeVisible();
    await shot('sales-custom');

    await page.getByRole('button', { name: 'Сбросить' }).click();
    await expect(summary).toHaveText(all, { timeout: 15_000 });
  });

  await step('reports', async () => {
    await page.goto(`${BASE}/reports`);
    await page.getByRole('tab', { name: 'Месяц' }).click();
    await page.getByTestId('top-products').waitFor();
    await page.waitForTimeout(800);
    await shot('reports', true);
    await page.getByTestId('top-products').getByRole('button').first().click();
    await page.getByTestId('top-product-details').waitFor();
    await page.keyboard.press('Escape');
  });

  await context.close();
}

await browser.close();
console.log(errors.length ? `Ошибки браузера:\n${errors.join('\n')}` : 'Ошибок в браузере нет');
console.log(failed ? `Не получилось: ${failed}` : 'Всё прошло');
process.exitCode = failed || errors.length ? 1 : 0;
