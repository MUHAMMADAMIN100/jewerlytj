/**
 * Снимки отчётов: страница, окна цифр, способов оплаты, товара, кассира и дня.
 * Попутно проверяет, что каждое окно открывается, и собирает ошибки браузера.
 *
 * Запуск: node scripts/shots-reports.mjs [папка]
 * Нужны запущенные API (порт 3010) и сайт (порт 5195).
 */
import { chromium, devices } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = process.argv[2] ?? 'screenshots/reports';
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

for (const mobile of [false, true]) {
  for (const theme of ['dark', 'light']) {
    const tag = `${mobile ? 'phone' : 'desktop'}-${theme}`;
    const context = await browser.newContext({
      ...(mobile ? devices['Pixel 7'] : { viewport: { width: 1440, height: 900 } }),
      locale: 'ru-RU',
      reducedMotion: 'reduce',
    });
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

    const shot = async (name) => {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${OUT}/${tag}-${name}.png`, fullPage: name === 'page' });
    };
    const closeDialog = async () => {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached' });
    };
    const expectDialog = async (name, testId) => {
      try {
        await page.getByTestId(testId).waitFor({ timeout: 8000 });
        await shot(name);
        await closeDialog();
        console.log(`  ok   ${tag} ${name}`);
      } catch (error) {
        failed += 1;
        console.log(`  FAIL ${tag} ${name}: ${error.message.split('\n')[0]}`);
        await page.screenshot({ path: `${OUT}/${tag}-${name}-FAIL.png` });
        await page.keyboard.press('Escape').catch(() => {});
      }
    };

    await page.goto(`${BASE}/reports`);
    await page.getByRole('tab', { name: 'Месяц' }).click();
    await page.getByText('Топ товаров').waitFor();
    await page.waitForTimeout(1200);
    await shot('page');

    await page.getByRole('button', { name: /Выручка/ }).first().click();
    await expectDialog('metric-revenue', 'metric-details');

    await page.getByRole('button', { name: /Продаж/ }).first().click();
    await expectDialog('metric-sales', 'metric-details');

    await page.getByRole('button', { name: /Наличные/ }).first().click();
    await expectDialog('payments', 'payments-details');

    // Кольцо: в центре его прямоугольника дырка, поэтому жмём на само кольцо —
    // верхняя середина, чуть ниже внешнего края.
    const donut = page.locator('.recharts-pie').first();
    const box = await donut.boundingBox();
    if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.08);
    await expectDialog('payments-from-donut', 'payments-details');

    const topCard = page.getByText('Топ товаров').locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]');
    await topCard.getByRole('button').first().click();
    await expectDialog('top-product', 'top-product-details');

    const cashierCard = page.getByText('По кассирам').locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]');
    await cashierCard.getByRole('button').first().click();
    await expectDialog('cashier', 'cashier-details');

    await page.locator('.recharts-bar-rectangle').first().click();
    await expectDialog('day', 'day-details');

    await context.close();
  }
}

await browser.close();
console.log(errors.length ? `Ошибки браузера:\n${errors.join('\n')}` : 'Ошибок в браузере нет');
console.log(failed ? `Не открылось окон: ${failed}` : 'Все окна открылись');
process.exitCode = failed || errors.length ? 1 : 0;
