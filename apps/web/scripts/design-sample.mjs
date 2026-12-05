/**
 * Снимки образца дизайна: касса, корзина и оплата на телефоне и компьютере,
 * в светлой и тёмной теме.
 *
 * Запуск: node scripts/design-sample.mjs <папка>
 * Нужны запущенные API (порт 3000) и сайт (порт 5195), вход — из e2e/.auth.
 */
import { chromium, devices } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const OUT = process.argv[2] ?? 'screenshots/design';
mkdirSync(OUT, { recursive: true });

const BASE = 'http://localhost:5195';
const cashier = JSON.parse(readFileSync('e2e/.auth/cashier.json', 'utf8'));
const browser = await chromium.launch();

async function withPage(mobile, theme, run) {
  const context = await browser.newContext({
    ...(mobile ? devices['Pixel 7'] : { viewport: { width: 1440, height: 900 } }),
    storageState: cashier,
    locale: 'ru-RU',
    colorScheme: theme,
  });
  const page = await context.newPage();
  await page.addInitScript((value) => {
    localStorage.setItem('chrono.theme', value);
    localStorage.removeItem('chrono.cart');
  }, theme);
  try {
    await run(page);
  } finally {
    await context.close();
  }
}

async function shot(page, name) {
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`снято: ${name}`);
}

async function ensureShift(page) {
  await page.goto(`${BASE}/shift`);
  await page.getByRole('heading', { name: 'Смена', exact: true }).waitFor();
  const open = page.getByRole('button', { name: 'Открыть смену' });
  if (await open.waitFor({ timeout: 3000 }).then(() => true, () => false)) {
    await page.getByLabel('Наличные на начало').fill('500');
    await open.click();
    await page.getByText('Должно быть в кассе').waitFor();
  }
}

async function fillCart(page) {
  await page.goto(`${BASE}/`);
  await page.getByRole('button', { name: 'Сканировать' }).first().waitFor();
  const tab = page.getByRole('button', { name: 'Товары', exact: true });
  if (await tab.isVisible()) await tab.click();
  for (const name of ['Casio F-91W-1 классика', 'Ремешок силиконовый 20 мм чёрный', 'Батарейка Renata 371']) {
    await page.getByRole('textbox', { name: 'Поиск' }).first().fill(name.split(' ')[0]);
    await page.getByRole('button', { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first().click();
  }
  await page.getByRole('textbox', { name: 'Поиск' }).first().fill('');
}

for (const theme of ['light', 'dark']) {
  await withPage(true, theme, async (page) => {
    await ensureShift(page);
    await fillCart(page);
    await page.waitForTimeout(400);
    await shot(page, `phone-catalog-${theme}`);

    await page.getByRole('button', { name: /^Корзина/ }).click();
    await shot(page, `phone-cart-${theme}`);

    await page.getByRole('button', { name: /^Оплатить/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Безналичный', exact: true }).click();
    await dialog.getByRole('group').getByRole('button', { name: 'Alif' }).click();
    await shot(page, `phone-payment-${theme}`);
  });

  await withPage(false, theme, async (page) => {
    await ensureShift(page);
    await fillCart(page);
    await shot(page, `desktop-pos-${theme}`);

    await page.getByRole('button', { name: /^Оплатить/ }).click();
    await shot(page, `desktop-payment-${theme}`);
  });
}

await browser.close();
