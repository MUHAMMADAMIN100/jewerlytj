/**
 * Снимки всех экранов после смены дизайна: телефон и компьютер, обе темы.
 *
 * Запуск: node scripts/design-all.mjs <папка>
 * Нужны запущенные API (порт 3010) и сайт (порт 5195), вход — из e2e/.auth.
 */
import { chromium, devices } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const OUT = process.argv[2] ?? 'screenshots/design/all';
mkdirSync(OUT, { recursive: true });

const BASE = 'http://localhost:5195';
const owner = JSON.parse(readFileSync('e2e/.auth/owner.json', 'utf8'));
const browser = await chromium.launch();

async function withPage({ mobile, theme, state }, run) {
  const context = await browser.newContext({
    ...(mobile ? devices['Pixel 7'] : { viewport: { width: 1440, height: 900 } }),
    ...(state ? { storageState: state } : {}),
    locale: 'ru-RU',
    colorScheme: theme,
  });
  const page = await context.newPage();
  await page.addInitScript((value) => localStorage.setItem('chrono.theme', value), theme);
  try {
    await run(page);
  } finally {
    await context.close();
  }
}

async function shot(page, name) {
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`снято: ${name}`);
}

const screens = [
  ['products', async (page) => {
    await page.goto(`${BASE}/products`);
    await page.getByTestId('product-card').first().waitFor();
  }],
  ['product-form', async (page) => {
    await page.goto(`${BASE}/products`);
    await page.getByTestId('product-card').first().waitFor();
    await page.getByRole('button', { name: 'Изменить' }).first().click();
    await page.getByRole('dialog').waitFor();
  }],
  ['sales', async (page) => {
    await page.goto(`${BASE}/sales`);
    await page.getByText(/Чек №/).first().waitFor();
  }],
  ['receipt', async (page) => {
    await page.goto(`${BASE}/sales`);
    await page.getByText(/Чек №/).first().click();
    await page.locator('#receipt-printable').waitFor();
  }],
  ['shift', async (page) => {
    await page.goto(`${BASE}/shift`);
    await page.getByRole('heading', { name: 'Смена', exact: true }).waitFor();
  }],
  ['reports', async (page) => {
    await page.goto(`${BASE}/reports`);
    await page.getByRole('heading', { name: 'Отчёты' }).waitFor();
    await page.getByRole('tab', { name: 'Месяц' }).click();
  }],
  ['settings', async (page) => {
    await page.goto(`${BASE}/settings`);
    await page.getByRole('list', { name: 'Способы безнала' }).waitFor();
  }],
  ['purchases', async (page) => {
    await page.goto(`${BASE}/purchases`);
    await page.waitForLoadState('networkidle');
  }],
];

for (const theme of ['light', 'dark']) {
  for (const mobile of [true, false]) {
    const device = mobile ? 'phone' : 'desktop';

    for (const [name, open] of screens) {
      await withPage({ mobile, theme, state: owner }, async (page) => {
        await open(page);
        await shot(page, `${device}-${name}-${theme}`);
      });
    }

    await withPage({ mobile, theme }, async (page) => {
      await page.goto(`${BASE}/login`);
      await page.getByLabel('Логин').waitFor();
      await shot(page, `${device}-login-${theme}`);
    });
  }
}

await browser.close();
