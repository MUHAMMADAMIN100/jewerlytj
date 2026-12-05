/**
 * Проверка развёрнутой связки фронтенда и бэкенда настоящим браузером.
 *
 * Ничего не создаёт: смену не открывает, продажи не проводит. База
 * принадлежит магазину, и тестовые записи попали бы в отчёты о выручке.
 *
 *   node scripts/check-live.mjs https://адрес-фронта логин пароль
 */
import { chromium, devices } from '@playwright/test';

const SITE = (process.argv[2] ?? '').replace(/\/$/, '');
const LOGIN = process.argv[3];
const PASSWORD = process.argv[4];

if (!SITE || !LOGIN || !PASSWORD) {
  console.error('Использование: node scripts/check-live.mjs <адрес> <логин> <пароль>');
  process.exit(1);
}

let passed = 0;
let failed = 0;

function check(name, condition, details = '') {
  if (condition) {
    passed += 1;
    console.log(`  ok    ${name}`);
  } else {
    failed += 1;
    console.log(`  ОШИБКА ${name}${details ? ` — ${details}` : ''}`);
  }
}

/**
 * Ждёт появления элемента и говорит, дождался ли.
 *
 * isVisible() проверяет состояние мгновенно и на ещё не отрисованной странице
 * отвечает «нет» — этого достаточно, чтобы проверка соврала о работающем
 * приложении.
 */
async function appears(locator, timeout = 15_000) {
  try {
    await locator.waitFor({ state: 'visible', timeout });
    return true;
  } catch {
    return false;
  }
}

const browser = await chromium.launch();
const context = await browser.newContext({
  ...devices['Pixel 7'],
  locale: 'ru-RU',
  timezoneId: 'Asia/Dushanbe',
});
const page = await context.newPage();

/** Ошибки браузера и неудачные запросы копятся и показываются в конце. */
const consoleErrors = [];
const failedRequests = [];

page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 200));
});
page.on('requestfailed', (request) => {
  // Причина отказа важнее адреса: во время намеренной проверки офлайна
  // запросы обязаны падать, и отличить это можно только по тексту ошибки.
  const reason = request.failure()?.errorText ?? '';
  failedRequests.push(`${request.method()} ${request.url().slice(0, 100)} — ${reason}`);
});

console.log(`Проверка развёрнутой кассы: ${SITE}\n`);

console.log('Открытие приложения');
const started = Date.now();
const response = await page.goto(SITE, { waitUntil: 'domcontentloaded' });
check('страница отдаётся', response?.status() === 200, String(response?.status()));

await page.waitForSelector('#root *', { timeout: 20_000 }).catch(() => undefined);
console.log(`  ··    первый экран за ${Date.now() - started} мс`);

check('приложение отрисовалось', await appears(page.locator('#root').locator('*').first()));
check('показан экран входа', await appears(page.getByLabel('Логин')));

console.log('\nВход и связь с сервером');
await page.getByLabel('Логин').fill(LOGIN);
await page.getByLabel('Пароль').fill(PASSWORD);
await page.getByRole('button', { name: 'Войти', exact: true }).click();

const loggedIn = await page
  .waitForURL((url) => !url.pathname.includes('/login'), { timeout: 25_000 })
  .then(() => true)
  .catch(() => false);
check('вход выполнен', loggedIn);

if (!loggedIn) {
  const message = await page.getByRole('alert').textContent().catch(() => null);
  console.log(`  ··    сообщение на экране: ${message ?? 'нет'}`);
}

if (loggedIn) {
  // Данные пришли с бэкенда — значит, браузер запросы не заблокировал.
  const banner = await appears(
    page.getByRole('alert').filter({ hasText: 'Нет связи' }),
    3000,
  );
  check('связь с сервером есть', !banner, 'показан баннер «нет связи»');

  await page.goto(`${SITE}/products`, { waitUntil: 'domcontentloaded' });
  check(
    'страница товаров открывается',
    await appears(page.getByRole('heading', { name: 'Товары' })),
  );

  await page.goto(`${SITE}/settings/store`, { waitUntil: 'domcontentloaded' });
  /**
   * Поле появляется пустым и заполняется, когда придут данные с сервера.
   *
   * Ждать надо именно это поле: у соседних полей на той же странице значения
   * есть с самого начала, и проверка «хоть где-то есть значение» проходит
   * мгновенно, ничего на самом деле не дождавшись.
   */
  const storeField = page.getByLabel('Название магазина');
  let storeName = null;

  if (await appears(storeField)) {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      const value = await storeField.inputValue().catch(() => '');
      if (value.length > 0) {
        storeName = value;
        break;
      }
      await page.waitForTimeout(250);
    }
  }
  check('настройки загружены с сервера', Boolean(storeName), String(storeName));
  if (storeName) console.log(`  ··    название магазина: ${storeName}`);
}

console.log('\nУстановка на телефон');
const manifestHref = await page
  .evaluate(() => document.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? null)
  .catch(() => null);
check('манифест подключён', Boolean(manifestHref));

if (manifestHref) {
  const manifest = await page.request.get(new URL(manifestHref, SITE).toString());
  const body = manifest.ok() ? await manifest.json() : null;
  check('манифест читается', manifest.ok(), String(manifest.status()));
  check('режим отдельного приложения', body?.display === 'standalone', body?.display);
  check('иконки на месте', (body?.icons?.length ?? 0) >= 2);
}

const controlled = await page
  .waitForFunction(() => navigator.serviceWorker?.controller !== null, null, { timeout: 25_000 })
  .then(() => true)
  .catch(() => false);
check('офлайн-режим включился', controlled, 'service worker не взял страницу под контроль');

if (controlled) {
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => undefined);

  const shellLoaded = await page
    .waitForSelector('#root *', { timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  check('приложение открывается без сети', shellLoaded);

  const text = await page.textContent('body').catch(() => '');
  check('вместо ошибки браузера — интерфейс', !text.includes('ERR_INTERNET_DISCONNECTED'));

  await context.setOffline(false);
}

console.log('\nОшибки в браузере');

// Проверка офлайна намеренно обрывает сеть, и браузер закономерно ругается на
// неудавшиеся запросы. Эти сообщения к ошибкам приложения не относятся.
const expectedOffline = /ERR_INTERNET_DISCONNECTED|ERR_FAILED|socket\.io|Failed to fetch/i;
const realErrors = consoleErrors.filter((item) => !expectedOffline.test(item));
const realFailures = failedRequests.filter((item) => !expectedOffline.test(item));

check('нет ошибок в консоли', realErrors.length === 0, realErrors.slice(0, 2).join(' | '));
check('нет неудавшихся запросов', realFailures.length === 0, realFailures.slice(0, 2).join(' | '));

console.log(`\n${'='.repeat(56)}`);
console.log(`Пройдено: ${passed}   Провалено: ${failed}`);
console.log('='.repeat(56));

await browser.close();
process.exitCode = failed === 0 ? 0 : 1;
