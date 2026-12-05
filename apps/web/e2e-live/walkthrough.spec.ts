import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

/**
 * Рабочий день магазина на развёрнутом сайте — руками живого пользователя.
 *
 * Владелец на компьютере заполняет магазин, заводит кассира, товар и приход,
 * открывает смену, продаёт за наличные и безнал со скидкой, оформляет
 * возврат, продажу в долг с погашением и расход, смотрит отчёты и закрывает
 * смену. Затем кассир на телефоне открывает свою смену и продаёт.
 *
 * Всё заводится через интерфейс с пометкой «ТЕСТ». Запускать только на новой
 * базе, которую после прогона очищают целиком, — проверки проводят продажи и
 * смены, и в рабочей базе магазина они попали бы в отчёты о выручке.
 *
 *   LIVE_SITE=https://… LIVE_API=https://… LIVE_LOGIN=… LIVE_PASSWORD=… \
 *     npx playwright test -c playwright.live.config.ts
 */

const SITE = need('LIVE_SITE');
const API = `${need('LIVE_API').replace(/\/$/, '')}/api`;
const OWNER = { login: need('LIVE_LOGIN'), password: need('LIVE_PASSWORD') };

const stamp = Date.now().toString().slice(-6);
const RING = `ТЕСТ Кольцо золото 585 ${stamp}`;
const EARRINGS = `ТЕСТ Серьги серебро 925 ${stamp}`;
const CATEGORY = `ТЕСТ Серьги ${stamp}`;
const CLIENT = `ТЕСТ Клиент ${stamp}`;
const CASHIER = {
  login: `test.kassir${stamp}`,
  fullName: `ТЕСТ Кассир ${stamp}`,
  password: `Kz-${randomBytes(9).toString('base64url')}`,
};

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Не задана переменная ${name}`);
  return value;
}

/** Ошибки браузера за весь сценарий: в конце их должно быть ноль. */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('response', (response) => {
    if (response.status() >= 500) errors.push(`${response.status()} ${response.url()}`);
  });
  return errors;
}

async function login(page: Page, account: { login: string; password: string }) {
  await page.goto(`${SITE}/login`);
  await page.getByLabel('Логин').fill(account.login);
  await page.getByLabel('Пароль').fill(account.password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
}

/** Запрос к API тем же токеном, что у открытой страницы. */
async function api<T>(page: Page, path: string): Promise<T> {
  const token = await page.evaluate(() => localStorage.getItem('chrono.accessToken'));
  const response = await page.request.get(`${API}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.status(), `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

function dialogNamed(page: Page, name: string) {
  return page.getByRole('dialog', { name });
}

async function appears(page: Page, locator: ReturnType<Page['getByRole']>, timeout = 4000) {
  try {
    await locator.waitFor({ state: 'visible', timeout });
    return true;
  } catch {
    return false;
  }
}

async function openShift(page: Page, cash: string) {
  await page.goto(`${SITE}/shift`);
  await expect(page.getByRole('heading', { name: 'Смена', exact: true })).toBeVisible();
  const open = page.getByRole('button', { name: 'Открыть смену' });
  await expect(open).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Наличные на начало').fill(cash);
  await open.click();
  await expect(page.getByText('Должно быть в кассе')).toBeVisible({ timeout: 15_000 });
}

/** Закрывает смену, вписав ровно ожидаемую наличность: расхождение — ноль. */
async function closeShift(page: Page) {
  const shift = await api<{ expectedCash: number }>(page, '/shifts/current');
  await page.goto(`${SITE}/shift`);
  await page.getByRole('button', { name: 'Закрыть смену', exact: true }).click();
  const dialog = page.getByRole('dialog').last();
  await dialog.getByLabel('Наличные по факту').fill((shift.expectedCash / 100).toFixed(2));
  await dialog.getByRole('button', { name: 'Закрыть смену' }).click();

  const summary = page.getByRole('dialog').last();
  await expect(summary.getByRole('heading', { name: 'Итоги смены' })).toBeVisible({
    timeout: 15_000,
  });
  await summary.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Открыть смену' })).toBeVisible({
    timeout: 15_000,
  });
  return shift.expectedCash;
}

async function openTab(page: Page, name: RegExp | string) {
  const tab = page.getByRole('button', { name, exact: typeof name === 'string' });
  if (await appears(page, tab, 1500)) await tab.click();
}

async function addToCart(page: Page, query: string, name: string) {
  await page.goto(`${SITE}/`);
  await expect(page.getByRole('button', { name: 'Сканировать' }).first()).toBeVisible({
    timeout: 20_000,
  });
  await openTab(page, 'Товары');
  const search = page.getByRole('textbox', { name: 'Поиск' }).first();
  await search.fill(query);
  await page.getByRole('button', { name: new RegExp(name) }).first().click();
  await openTab(page, /^Корзина/);
}

async function finishSale(page: Page) {
  await expect(page.getByRole('heading', { name: 'Продажа проведена' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText(/Чек № \d+/).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#receipt-printable')).toContainText(/jewelry\.tj/i);
  await page.getByRole('button', { name: 'Новая продажа' }).click();
}

interface ProductRow {
  nameRu: string;
  stock: number;
  price: number;
  averageCost?: number;
  barcode: string;
}

async function product(page: Page, name: string) {
  const rows = await api<ProductRow[]>(page, `/products?search=${encodeURIComponent(name)}`);
  const row = rows.find((item) => item.nameRu === name);
  expect(row, `товар «${name}» найден`).toBeTruthy();
  return row!;
}

test.describe.configure({ mode: 'serial' });

test.describe('Владелец за компьютером', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('полный рабочий день', async ({ page }) => {
    test.setTimeout(6 * 60_000);
    const errors = watchErrors(page);

    await test.step('вход', async () => {
      await login(page, OWNER);
      await expect(page.getByText('JEWELRY.TJ').first()).toBeVisible();
    });

    await test.step('настройки магазина: адрес и телефон для чека', async () => {
      await page.goto(`${SITE}/settings/store`);
      await expect(page.getByLabel('Название магазина')).toHaveValue('jewelry.tj');
      await page.getByLabel('Адрес').fill('ТЕСТ Душанбе');
      await page.getByLabel('Телефон', { exact: true }).fill('+992 90 000 00 00');
      await page.getByRole('button', { name: 'Сохранить' }).first().click();
      await expect(page.getByText('Сохранено').first()).toBeVisible();
      await page.reload();
      await expect(page.getByLabel('Адрес')).toHaveValue('ТЕСТ Душанбе');
    });

    await test.step('новый кассир', async () => {
      await page.goto(`${SITE}/settings/employees`);
      await page.getByRole('button', { name: 'Добавить', exact: true }).click();
      const form = page.getByRole('dialog');
      await form.getByLabel('Имя и фамилия').fill(CASHIER.fullName);
      await form.getByLabel('Логин').fill(CASHIER.login);
      await form.getByLabel('Пароль').fill(CASHIER.password);
      await form.getByRole('button', { name: 'Сохранить' }).click();
      await expect(form).toBeHidden({ timeout: 15_000 });
      await expect(page.getByText(CASHIER.fullName)).toBeVisible();
    });

    await test.step('новый товар с остатком: система выдаёт свой штрихкод', async () => {
      await page.goto(`${SITE}/products`);
      await page.getByRole('button', { name: /Новый товар/ }).click();
      const form = page.getByRole('dialog');
      await form.getByLabel('Название', { exact: true }).fill(RING);
      await form.getByLabel('Цена продажи').fill('2500');
      await form.getByLabel('Закупочная цена').fill('1800');
      await form.getByLabel('Остаток', { exact: true }).fill('3');
      await form.getByRole('button', { name: 'Сохранить' }).click();
      await expect(form).toBeHidden({ timeout: 15_000 });

      const ring = await product(page, RING);
      expect(ring.stock).toBe(3);
      expect(ring.price).toBe(250_000);
      expect(ring.barcode).toMatch(/^200\d{10}$/);

      // Поиск без учёта регистра и по части слова.
      await page.getByRole('textbox', { name: 'Поиск' }).first().fill('кольцо ЗОЛОТО');
      await expect(page.getByText(RING).first()).toBeVisible();
    });

    await test.step('приход: новый товар и новая категория прямо из накладной', async () => {
      await page.goto(`${SITE}/purchases`);
      await expect(page.getByRole('heading', { name: 'Приход товара' })).toBeVisible();
      await page.getByRole('button', { name: /Новый приход/ }).click();
      const purchase = dialogNamed(page, 'Новый приход');
      await purchase.getByRole('button', { name: 'Позиция', exact: true }).click();
      const picker = dialogNamed(page, 'Позиция');
      await picker.getByRole('button', { name: 'Новый товар' }).click();

      const form = dialogNamed(page, 'Новый товар');
      await form.getByLabel('Название', { exact: true }).fill(EARRINGS);
      // В новом магазине категорий ещё нет — кнопка подписана иначе.
      await form.getByRole('button', { name: /Новая категория|Категорий пока нет/ }).click();
      const category = form.getByLabel('Новая категория', { exact: true });
      await category.fill(CATEGORY);
      await category.press('Enter');
      await expect(page.getByText('Категория создана')).toBeVisible();
      await form.getByLabel('Цена продажи', { exact: true }).fill('450');
      await form.getByRole('button', { name: 'Сохранить' }).click();
      await expect(form).toBeHidden();

      await expect(purchase.getByText(EARRINGS)).toBeVisible();
      await purchase.getByLabel('Количество').fill('6');
      await purchase.getByLabel('Закупочная цена').fill('300');
      await purchase.getByRole('button', { name: 'Провести' }).click();
      await expect(page.getByText('Товар оприходован')).toBeVisible({ timeout: 15_000 });

      const earrings = await product(page, EARRINGS);
      expect(earrings.stock).toBe(6);
      expect(earrings.averageCost).toBe(30_000);
    });

    await test.step('открытие смены', async () => {
      await openShift(page, '1000');
    });

    await test.step('продажа за наличные', async () => {
      await addToCart(page, 'кольцо', RING);
      await page.getByRole('button', { name: /^Оплатить/ }).click();
      const payment = page.getByRole('dialog');
      await expect(payment.getByRole('heading', { name: 'Оплата' })).toBeVisible();
      await payment.getByRole('button', { name: /^Оплатить/ }).click();
      await finishSale(page);
      expect((await product(page, RING)).stock).toBe(2);
    });

    await test.step('продажа двух серёг со скидкой 10% по безналу (Alif)', async () => {
      await addToCart(page, 'серьги', EARRINGS);
      await page.getByRole('button', { name: 'Количество +1' }).first().click();
      await expect(page.getByText('900.00').first()).toBeVisible();

      await page.getByRole('button', { name: 'Скидка на чек' }).click();
      const discount = page.getByRole('dialog');
      await discount.getByRole('button', { name: '10%' }).click();
      await discount.getByRole('button', { name: 'Подтвердить' }).click();
      await expect(page.getByText('810.00').first()).toBeVisible();

      await page.getByRole('button', { name: /^Оплатить/ }).click();
      const payment = page.getByRole('dialog');
      await payment.getByRole('button', { name: 'Безналичный', exact: true }).click();
      await payment
        .getByRole('group', { name: 'Куда пришли деньги?' })
        .getByRole('button', { name: 'Alif' })
        .click();
      await payment.getByRole('button', { name: /^Оплатить/ }).click();
      await finishSale(page);
      expect((await product(page, EARRINGS)).stock).toBe(4);
    });

    await test.step('возврат одной пары серёг из истории продаж', async () => {
      await page.goto(`${SITE}/sales`);
      await page.getByText(/Чек № \d+/).first().click();
      const receipt = page.getByRole('dialog');
      await expect(receipt).toContainText(EARRINGS);
      await receipt.getByRole('button', { name: 'Возврат' }).click();
      const form = page.getByRole('dialog').last();
      await form.getByRole('button', { name: '+1' }).first().click();
      await form.getByRole('button', { name: 'Оформить возврат' }).click();
      await expect(page.getByText('Возврат оформлен')).toBeVisible({ timeout: 15_000 });
      expect((await product(page, EARRINGS)).stock).toBe(5);
    });

    await test.step('продажа в долг с предоплатой и погашение остатка', async () => {
      await addToCart(page, 'серьги', EARRINGS);
      await page.getByRole('button', { name: /^Оплатить/ }).click();
      const payment = page.getByRole('dialog');
      await payment.getByRole('button', { name: 'В долг', exact: true }).click();
      const form = payment.getByTestId('debt-form');
      await form.getByLabel('Имя клиента').fill(CLIENT);
      await form.getByLabel('Телефон клиента').fill('+992 90 555 12 34');
      await form.getByLabel('Оплачено сразу').fill('100');
      await payment.getByRole('button', { name: /^В долг ·/ }).click();
      await expect(page.getByTestId('sale-debt')).toContainText('350.00');
      await finishSale(page);

      await page.goto(`${SITE}/debts`);
      await page.getByRole('textbox', { name: 'Имя или телефон' }).fill(CLIENT);
      const row = page.getByTestId('debt-row').filter({ hasText: CLIENT });
      await expect(row).toHaveCount(1);
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
      await row.click();
      await expect(page.getByTestId('debt-details')).toBeVisible();
      await page.getByRole('button', { name: 'Погасить', exact: true }).click();
      const repay = page.getByRole('dialog', { name: 'Погашение долга' });
      await repay.getByRole('button', { name: 'Весь остаток' }).click();
      await repay.getByRole('button', { name: /^Погасить · 350\.00/ }).click();
      await expect(page.getByText(`${CLIENT} — Долг погашен полностью`)).toBeVisible();
    });

    await test.step('расход из кассы', async () => {
      await page.goto(`${SITE}/expenses`);
      await expect(page.getByRole('heading', { name: 'Расходы', exact: true })).toBeVisible();
      await page.getByTestId('new-expense').click();
      // У владельца по умолчанию «Не из кассы»: курьеру платят из ящика.
      await page.getByTestId('expense-form').getByRole('tab', { name: 'Из кассы', exact: true }).click();
      await page.getByTestId('expense-amount').fill('25');
      await page.getByTestId('expense-form').getByRole('combobox', { name: 'Статья' }).click();
      await page.getByRole('option', { name: 'Доставка', exact: true }).click();
      await page.getByTestId('expense-comment').fill(`ТЕСТ курьер ${stamp}`);
      await page.getByTestId('save-expense').click();
      await expect(page.getByText('Расход записан: 25.00 с.')).toBeVisible();
    });

    await test.step('отчёты показывают выручку дня', async () => {
      await page.goto(`${SITE}/reports`);
      await expect(page.getByRole('heading', { name: 'Отчёты' })).toBeVisible();
      await expect(page.getByText('Выручка').first()).toBeVisible();
      await expect(page.getByText('Прибыль').first()).toBeVisible();
    });

    await test.step('раздел «Нет в наличии» открывается', async () => {
      await page.goto(`${SITE}/out-of-stock`);
      await expect(page.getByRole('heading', { name: 'Нет в наличии' })).toBeVisible();
    });

    await test.step('закрытие смены без расхождения', async () => {
      // 1000 на начало + 2500 кольцо + 100 предоплата + 350 погашение − 25
      // расход − возврат: деньги за возврат выдаются из кассы наличными.
      const returns = await api<{ returnsTotal: number }>(page, '/shifts/current');
      const expected = await closeShift(page);
      console.log(`Возвраты за смену: ${returns.returnsTotal / 100}; в кассе: ${expected / 100}`);
      expect(expected).toBe(392_500 - returns.returnsTotal);
    });

    expect(errors, 'ошибки в браузере').toEqual([]);
  });
});

test.describe('Кассир с телефона', () => {
  test.use({
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 2.625,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  });

  test('своя смена и продажа, закупочные цены скрыты', async ({ page }) => {
    test.setTimeout(4 * 60_000);
    const errors = watchErrors(page);

    await login(page, CASHIER);

    await test.step('настройки кассиру недоступны', async () => {
      await page.goto(`${SITE}/settings/employees`);
      // Раздел только для владельца: кассира возвращает на кассу.
      await expect(page).not.toHaveURL(/\/settings/);
      await expect(page.getByRole('heading', { name: 'Сотрудники' })).toHaveCount(0);

      // И сервер не отдаёт список сотрудников в обход интерфейса.
      const token = await page.evaluate(() => localStorage.getItem('chrono.accessToken'));
      const users = await page.request.get(`${API}/users`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(users.status()).toBe(403);
    });

    await test.step('сервер не отдаёт кассиру закупочную цену', async () => {
      const earrings = await product(page, EARRINGS);
      expect(earrings.averageCost).toBeUndefined();
      expect(earrings.stock).toBe(4);
    });

    await test.step('смена, продажа, закрытие', async () => {
      await openShift(page, '200');
      await addToCart(page, 'серьги', EARRINGS);
      await page.getByRole('button', { name: /^Оплатить/ }).click();
      await page.getByRole('dialog').getByRole('button', { name: /^Оплатить/ }).click();
      await finishSale(page);
      expect(await closeShift(page)).toBe(65_000);
    });

    expect(errors, 'ошибки в браузере').toEqual([]);
  });
});
