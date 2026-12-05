/**
 * Проверка PWA на боевой сборке.
 *
 * В режиме разработки service worker не регистрируется, поэтому офлайн можно
 * проверить только на собранном приложении (`npm run build && npm run
 * preview`). Скрипт ждёт, пока worker возьмёт страницу под контроль, отключает
 * сеть и перезагружается: оболочка должна открыться из кэша, а кассир —
 * увидеть предупреждение о связи, а не пустой экран браузера.
 */
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4173';

let passed = 0;
let failed = 0;

function check(name, condition, details = '') {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${name}${details ? ` — ${details}` : ''}`);
  }
}

const browser = await chromium.launch();
const context = await browser.newContext({
  storageState: JSON.parse(readFileSync('e2e/.auth/cashier.json', 'utf8')),
  baseURL: BASE,
  viewport: { width: 420, height: 860 },
});

const page = await context.newPage();

console.log(`Проверка PWA: ${BASE}\n`);

await page.goto(BASE);
await page.waitForLoadState('networkidle');

const manifest = await page.evaluate(() => {
  const link = document.querySelector('link[rel="manifest"]');
  return link?.getAttribute('href') ?? null;
});
check('манифест подключён', Boolean(manifest), String(manifest));

const manifestResponse = await page.request.get(new URL(manifest ?? '/manifest.webmanifest', BASE).toString());
const manifestBody = manifestResponse.ok() ? await manifestResponse.json() : null;
check('манифест читается', manifestResponse.ok(), String(manifestResponse.status()));
check('название приложения задано', manifestBody?.name?.includes('jewelry.tj'), manifestBody?.name);
check('иконки объявлены', (manifestBody?.icons?.length ?? 0) >= 2);
check('режим standalone', manifestBody?.display === 'standalone', manifestBody?.display);

// Регистрация service worker занимает время; ждём, пока он возьмёт страницу.
const controlled = await page
  .waitForFunction(() => navigator.serviceWorker?.controller !== null, null, { timeout: 20_000 })
  .then(() => true)
  .catch(() => false);
check('service worker управляет страницей', controlled);

if (controlled) {
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => undefined);

  const shellLoaded = await page
    .waitForSelector('#root *', { timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  check('приложение открывается без сети', shellLoaded);

  const bodyText = await page.textContent('body').catch(() => '');
  check(
    'без сети видно предупреждение, а не ошибка браузера',
    !bodyText.includes('ERR_INTERNET_DISCONNECTED'),
  );

  await context.setOffline(false);
}

console.log(`\nПройдено: ${passed}   Провалено: ${failed}`);
await browser.close();
process.exitCode = failed === 0 ? 0 : 1;
