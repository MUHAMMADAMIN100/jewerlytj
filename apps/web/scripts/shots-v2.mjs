/**
 * Снимки таблицы товаров, карточки товара и разделов настроек.
 *
 * Запуск: node scripts/shots-v2.mjs [папка]
 * Нужны запущенные API (порт 3010) и сайт (порт 5195).
 */
import { chromium, devices } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = process.argv[2] ?? 'screenshots/v2';
const BASE = 'http://localhost:5195';
mkdirSync(OUT, { recursive: true });

const response = await fetch('http://localhost:3010/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ login: 'admin', password: 'admin12345' }),
});
const owner = await response.json();

const browser = await chromium.launch();

for (const mobile of [false, true]) {
  const tag = mobile ? 'phone' : 'desktop';
  const context = await browser.newContext({
    ...(mobile ? devices['Pixel 7'] : { viewport: { width: 1440, height: 900 } }),
    locale: 'ru-RU',
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.log('PAGEERROR', error.message));
  await page.addInitScript((tokens) => {
    localStorage.setItem('chrono.theme', 'dark');
    localStorage.setItem('chrono.accessToken', tokens.accessToken);
    localStorage.setItem('chrono.refreshToken', tokens.refreshToken);
    localStorage.setItem('chrono.user', JSON.stringify(tokens.user));
  }, owner);

  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
    console.log(`  ${tag}-${name}`);
  };

  await page.goto(`${BASE}/products`);
  await page.getByTestId('product-card').first().waitFor();
  // Пока список приглушён после загрузки, он не принимает нажатия.
  await page.locator('[aria-busy="true"]').waitFor({ state: 'detached' }).catch(() => {});
  await shot('products');

  await page.getByTestId('product-card').filter({ hasText: 'Casio F-91W' }).first().click();
  await page.getByTestId('product-details').waitFor({ timeout: 5000 }).catch(async (error) => {
    await page.screenshot({ path: `${OUT}/${tag}-FAIL.png` });
    throw error;
  });
  await shot('product-details');
  await page.keyboard.press('Escape');

  await page.goto(`${BASE}/settings`);
  await page.waitForTimeout(500);
  await shot('settings');

  await page.goto(`${BASE}/settings/employees`);
  await page.getByText('Сотрудники').first().waitFor();
  await shot('settings-employees');

  await context.close();
}

await browser.close();
