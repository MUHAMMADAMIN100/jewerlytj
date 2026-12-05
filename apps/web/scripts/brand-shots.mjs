/**
 * Снимки ключевых экранов в фирменном стиле: телефон и компьютер, тёмная и
 * светлая тема.
 *
 * Запуск: node scripts/brand-shots.mjs [папка]
 * Нужны запущенные API (порт 3010) и сайт (порт 5195) с наполненной базой.
 * Вход — через API, без формы: форма входа упирается в ограничение частоты.
 */
import { chromium, devices } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = process.argv[2] ?? 'screenshots/brand';
const API = 'http://localhost:3010/api';
const BASE = 'http://localhost:5195';
mkdirSync(OUT, { recursive: true });

async function login(login, password) {
  const response = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login, password }),
  });
  if (!response.ok) throw new Error(`Вход ${login}: ${response.status}`);
  return response.json();
}

async function ensureShift(tokens) {
  const headers = {
    Authorization: `Bearer ${tokens.accessToken}`,
    'Content-Type': 'application/json',
  };
  const current = await fetch(`${API}/shifts/current`, { headers });
  const text = await current.text();
  if (text && text !== 'null') return;
  await fetch(`${API}/shifts/open`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ openingCash: 50000 }),
  });
}

const cashier = await login('kassir', 'kassir12345');
const owner = await login('admin', 'admin12345');
await ensureShift(cashier);
await ensureShift(owner);

const browser = await chromium.launch();

async function withPage({ mobile, theme, tokens }, run) {
  const context = await browser.newContext({
    ...(mobile ? devices['Pixel 7'] : { viewport: { width: 1440, height: 900 } }),
    locale: 'ru-RU',
    colorScheme: theme,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await page.addInitScript(
    ({ theme, tokens }) => {
      localStorage.setItem('chrono.theme', theme);
      if (tokens) {
        localStorage.setItem('chrono.accessToken', tokens.accessToken);
        localStorage.setItem('chrono.refreshToken', tokens.refreshToken);
        localStorage.setItem('chrono.user', JSON.stringify(tokens.user));
      }
    },
    { theme, tokens },
  );
  try {
    await run(page);
  } finally {
    await context.close();
  }
}

async function shot(page, name) {
  // Шрифты с Google подгружаются не сразу: снимок до них показал бы
  // запасную антикву вместо фирменной.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`  ${name}`);
}

for (const mobile of [true, false]) {
  for (const theme of ['dark', 'light']) {
    const tag = `${mobile ? 'phone' : 'desktop'}-${theme}`;
    console.log(tag);

    await withPage({ mobile, theme, tokens: null }, async (page) => {
      await page.goto(`${BASE}/login`);
      await page.getByLabel('Логин').waitFor();
      await shot(page, `${tag}-01-login`);
    });

    await withPage({ mobile, theme, tokens: cashier }, async (page) => {
      await page.goto(BASE);
      await page.getByPlaceholder('Поиск').first().waitFor();
      await page.getByText(/Casio|Tissot/).first().waitFor({ timeout: 10_000 }).catch(() => {});
      await shot(page, `${tag}-02-pos`);

      // Две позиции в корзину — чтобы был виден итог.
      const rows = page.locator('button:has(.avatar-tint)');
      await rows.nth(0).click();
      await rows.nth(1).click();
      if (mobile) await page.getByRole('button', { name: /^Корзина/ }).click();
      await shot(page, `${tag}-03-cart`);

      await page.getByRole('button', { name: /^Оплатить/ }).first().click();
      await page.getByRole('dialog').waitFor();
      await page.waitForTimeout(300);
      await shot(page, `${tag}-04-payment`);
      await page.keyboard.press('Escape');

      await page.goto(`${BASE}/shift`);
      await page.getByText('Должно быть в кассе').waitFor();
      await shot(page, `${tag}-05-shift`);
    });

    await withPage({ mobile, theme, tokens: owner }, async (page) => {
      await page.goto(`${BASE}/products`);
      await page.locator('[data-testid="product-card"]').first().waitFor();
      await shot(page, `${tag}-06-products`);

      await page.goto(`${BASE}/reports`);
      await page.getByRole('heading', { name: 'Отчёты' }).waitFor();
      await page.waitForTimeout(800);
      await shot(page, `${tag}-07-reports`);

      await page.goto(`${BASE}/settings`);
      await page.getByRole('heading', { name: 'Настройки' }).waitFor();
      await shot(page, `${tag}-08-settings`);
    });
  }
}

await browser.close();
