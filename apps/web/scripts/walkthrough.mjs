/**
 * Живой проход по кассе глазами пользователя: вход формой, продажа со
 * скидкой и безналом, чек, возврат, блокировка и вход по PIN, таджикский язык,
 * форма товара. На каждом шаге — снимок экрана для просмотра глазами.
 *
 * Запуск: node scripts/walkthrough.mjs [папка] [phone|desktop]
 * Нужны запущенные API (порт 3010) и сайт (порт 5195) с наполненной базой.
 */
import { chromium, devices } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = process.argv[2] ?? 'screenshots/walkthrough';
const MODE = process.argv[3] ?? 'phone';
const BASE = 'http://localhost:5195';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  ...(MODE === 'phone' ? devices['Pixel 7'] : { viewport: { width: 1440, height: 900 } }),
  locale: 'ru-RU',
  colorScheme: 'dark',
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});

let step = 0;
async function shot(name) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(350);
  step += 1;
  await page.screenshot({ path: `${OUT}/${MODE}-${String(step).padStart(2, '0')}-${name}.png` });
  console.log(`  ${step}. ${name}`);
}

const dialog = () => page.getByRole('dialog').last();
const phone = MODE === 'phone';

// Вход формой, как кассир утром.
await page.goto(`${BASE}/login`);
await page.getByLabel('Логин').fill('kassir');
await page.getByLabel('Пароль').fill('kassir12345');
await page.getByRole('button', { name: 'Войти', exact: true }).click();
await page.waitForURL((url) => !url.pathname.startsWith('/login'));

// Смена: открыть, если закрыта.
await page.goto(`${BASE}/shift`);
const open = page.getByRole('button', { name: 'Открыть смену' });
if (await open.isVisible().catch(() => false)) {
  await page.getByLabel('Наличные на начало').fill('500');
  await open.click();
}
await page.getByText('Должно быть в кассе').waitFor();

// Продажа: поиск, два товара, скидка 10 % на чек, безнал на Alif.
await page.goto(BASE);
const search = page.getByRole('textbox', { name: 'Поиск' }).first();
await search.fill('casio');
await page.getByRole('button', { name: /Casio A168WG-9/ }).first().click();
await search.fill('ремешок кожаный');
await page.getByRole('button', { name: /Ремешок кожаный/ }).first().click();
if (phone) await page.getByRole('button', { name: /^Корзина/ }).click();
await page.getByRole('button', { name: 'Скидка на чек' }).click();
await dialog().getByRole('button', { name: '10%' }).click();
await shot('discount-dialog');
await dialog().getByRole('button', { name: 'Подтвердить' }).click();
await shot('cart-with-discount');

await page.getByRole('button', { name: /^Оплатить/ }).first().click();
await dialog().getByRole('button', { name: /Безналичный/ }).first().click();
await shot('payment-choose-bank');
await dialog().getByRole('button', { name: 'Alif', exact: true }).click();
await dialog().getByRole('button', { name: /^Оплатить/ }).click();
await page.getByText(/Чек № \d+/).first().waitFor({ timeout: 15_000 });
await shot('sale-receipt');
await page.getByRole('button', { name: 'Новая продажа' }).click();

// Возврат одной позиции из этого чека.
await page.goto(`${BASE}/sales`);
await page.getByRole('button', { name: /Чек № \d+/ }).first().click();
await shot('receipt-from-history');
await dialog().getByRole('button', { name: 'Возврат' }).click();
await dialog().getByRole('button', { name: 'Количество +1' }).first().click();
await shot('return-dialog');
await dialog().getByRole('button', { name: 'Оформить возврат' }).click();
await page.getByText('Возврат оформлен').waitFor();
await shot('receipt-after-return');
await page.keyboard.press('Escape');

// Блокировка и вход по PIN.
await page.goto(`${BASE}/shift`);
await page.getByRole('button', { name: 'Заблокировать' }).click();
await page.getByRole('button', { name: '2', exact: true }).waitFor();
await shot('pin-screen');
for (const digit of '2468') {
  await page.getByRole('button', { name: digit, exact: true }).click();
}
await page.waitForURL((url) => !url.pathname.startsWith('/login'));

// Таджикский: проверка букв ғ, ҳ, қ, ҷ, ӣ, ӯ в антикве и гротеске.
await page.goto(`${BASE}/shift`);
await page.getByRole('radio', { name: 'Тоҷикӣ' }).or(page.getByRole('tab', { name: 'Тоҷикӣ' })).first().click();
await page.goto(BASE);
await page.waitForTimeout(500);
await shot('tajik-pos');
await page.goto(`${BASE}/shift`);
await shot('tajik-shift');
await page.getByRole('tab', { name: 'Русский' }).first().click();

// Владелец: форма товара с камерой и новой категорией.
await page.evaluate(() => localStorage.clear());
await page.goto(`${BASE}/login`);
await page.getByLabel('Логин').fill('admin');
await page.getByLabel('Пароль').fill('admin12345');
await page.getByRole('button', { name: 'Войти', exact: true }).click();
await page.waitForURL((url) => !url.pathname.startsWith('/login'));
await page.goto(`${BASE}/products`);
await page.getByRole('button', { name: /Новый товар/ }).click();
await dialog().getByRole('button', { name: /Новая категория/ }).click();
await shot('product-form');
await page.keyboard.press('Escape');

await page.goto(`${BASE}/settings`);
await shot('settings');

console.log(errors.length ? `Ошибки в браузере:\n${errors.join('\n')}` : 'Ошибок в браузере нет');
await browser.close();
