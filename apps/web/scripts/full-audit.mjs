/**
 * Полный аудит кассы глазами живых людей: владелец и кассир работают
 * одновременно в двух браузерах и проходят все операции системы через
 * интерфейс. После каждого шага цифры сверяются — на экране и с сервером.
 *
 * Запуск:
 *   node scripts/full-audit.mjs <сайт> <api> <логин владельца> <пароль> [cashier=phone|desktop]
 *   node scripts/full-audit.mjs http://localhost:5195 http://localhost:3010 admin admin12345 phone
 *
 * Годится и для боевого сайта: всё, что создаётся, помечено «ТЕСТ» и
 * уникальным номером, а в конце убирается, что можно убрать (товары — в
 * архив, тестовый банк удаляется, тестовый кассир отключается, данные
 * магазина возвращаются). Чеки и смены из базы не удаляются — они остаются
 * в отчётах с пометкой «ТЕСТ» в названиях товаров.
 */
import { chromium, devices, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const [SITE, API, OWNER_LOGIN, OWNER_PASSWORD, CASHIER_MODE = 'phone'] = process.argv.slice(2);
if (!SITE || !API || !OWNER_LOGIN || !OWNER_PASSWORD) {
  console.error('Использование: node scripts/full-audit.mjs <сайт> <api> <логин> <пароль> [phone|desktop]');
  process.exit(2);
}

const OUT = 'screenshots/audit';
mkdirSync(OUT, { recursive: true });
const TAG = Date.now().toString().slice(-6);
const NAME_A = `ТЕСТ Часы ${TAG}`;
const NAME_A2 = `ТЕСТ Часы ${TAG} Премиум`;
const NAME_B = `ТЕСТ Ремешок ${TAG}`;
const NAME_C = `ТЕСТ Новинка ${TAG}`;
const DEBTOR = `ТЕСТ Должник ${TAG}`;
const CATEGORY = `ТЕСТ Категория ${TAG}`;
const BANK = `ТЕСТ Банк ${TAG}`;
const BANK2 = `ТЕСТ Банк ${TAG} плюс`;
const CASHIER_NAME = `ТЕСТ Кассир ${TAG}`;
const CASHIER_LOGIN = `test.kassir.${TAG}`;
const CASHIER_PASSWORD = `pervyi-parol-${TAG}`;
const CASHIER_PASSWORD2 = `vtoroi-parol-${TAG}`;
const PIN = '5937';
/** Заводской штрихкод товара Б: EAN-13 с верной контрольной цифрой. */
const BARCODE_B = ean13(`46${TAG}${'1234'}`.slice(0, 12));

function ean13(twelve) {
  let sum = 0;
  for (let index = 0; index < 12; index += 1) sum += Number(twelve[index]) * (index % 2 ? 3 : 1);
  return twelve + ((10 - (sum % 10)) % 10);
}

// ─── Отчёт ────────────────────────────────────────────────────────────────
let passed = 0;
const failures = [];
function ok(name) {
  passed += 1;
  console.log(`  ok   ${name}`);
}
function fail(name, error) {
  // AUDIT_VERBOSE=1 — полный текст ошибки: какой элемент и что ждали.
  const message = String(error?.message ?? error)
    .split('\n')
    .slice(0, process.env.AUDIT_VERBOSE ? 12 : 1)
    .join(' | ');
  failures.push(`${name}: ${message}`);
  console.log(`  FAIL ${name} — ${message}`);
}
async function step(name, page, run) {
  try {
    await run();
    ok(name);
    return true;
  } catch (error) {
    fail(name, error);
    await page
      ?.screenshot({ path: `${OUT}/${CASHIER_MODE}-${TAG}-${name.replace(/[^\p{L}\d]+/gu, '_')}.png` })
      .catch(() => {});
    return false;
  }
}
function section(title) {
  console.log(`\n${title}`);
}

// ─── Сервер: сверка цифр ──────────────────────────────────────────────────
let ownerToken = '';
async function apiGet(path) {
  const response = await fetch(`${API}/api${path}`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}
async function product(name) {
  const list = await apiGet(`/products?includeArchived=true&search=${encodeURIComponent(name)}`);
  const found = list.find((item) => item.nameRu === name);
  if (!found) throw new Error(`товар «${name}» не найден`);
  return found;
}
function equal(actual, expected, what) {
  if (actual !== expected) throw new Error(`${what}: ожидалось ${expected}, получено ${actual}`);
}

// ─── Браузеры ─────────────────────────────────────────────────────────────
const browser = await chromium.launch();
const cashierPhone = CASHIER_MODE === 'phone';
const ownerContext = await browser.newContext({
  ...(cashierPhone ? { viewport: { width: 1440, height: 900 } } : devices['Pixel 7']),
  locale: 'ru-RU',
});
const cashierContext = await browser.newContext({
  ...(cashierPhone ? devices['Pixel 7'] : { viewport: { width: 1440, height: 900 } }),
  locale: 'ru-RU',
  permissions: ['camera'],
});
const owner = await ownerContext.newPage();
const cashier = await cashierContext.newPage();
const browserErrors = [];
for (const [who, page] of [
  ['владелец', owner],
  ['кассир', cashier],
]) {
  page.on('pageerror', (error) => browserErrors.push(`${who}: ${error.message}`));
  // Окна печати не открываем по-настоящему: браузер без экрана зависнет на
  // диалоге принтера. Достаточно, что окно попросили открыть.
  await page.addInitScript(() => {
    window.open = () => {
      window.__printRequested = (window.__printRequested ?? 0) + 1;
      return null;
    };
  });
}

const dialog = (page) => page.getByRole('dialog').last();
async function toast(page, text) {
  await expect(page.getByText(text).last()).toBeVisible({ timeout: 15_000 });
}
async function login(page, loginValue, password) {
  await page.goto(`${SITE}/login`);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${SITE}/login`);
  await page.getByLabel('Логин').fill(loginValue);
  await page.getByLabel('Пароль').fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
}
async function openProducts(page, query) {
  await page.goto(`${SITE}/products`);
  const search = page.getByRole('textbox', { name: 'Поиск' }).first();
  await search.fill(query);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
}
function productRow(page, name) {
  return page.getByTestId('product-card').filter({ has: page.getByText(name, { exact: true }) });
}
async function toCart(page) {
  const tab = page.getByRole('button', { name: /^Корзина/ });
  if (await tab.isVisible().catch(() => false)) await tab.click();
}
async function toCatalog(page) {
  const tab = page.getByRole('button', { name: 'Товары', exact: true });
  if (await tab.isVisible().catch(() => false)) await tab.click();
}
async function addBySearch(page, query, name) {
  await toCatalog(page);
  const search = page.getByRole('textbox', { name: 'Поиск' }).first();
  await search.fill(query);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
  await page.getByRole('button', { name: new RegExp(name) }).first().click();
}
async function shiftChannel(page, name) {
  await page.goto(`${SITE}/shift`);
  const row = page.getByTestId('cashless-stat').locator('li').filter({ hasText: name });
  const text = (await row.innerText()).replace(/\s/g, '');
  return Number(text.match(/(\d+\.\d{2})$/)?.[1] ?? NaN);
}

// Данные магазина до аудита — вернутся в конце.
let storeBefore = null;

try {
  // ═══ Владелец: вход и настройки ═══════════════════════════════════════
  section('Владелец: вход и настройки');

  await step('владелец входит по паролю', owner, async () => {
    await login(owner, OWNER_LOGIN, OWNER_PASSWORD);
    ownerToken = await owner.evaluate(() => localStorage.getItem('chrono.accessToken'));
    storeBefore = await apiGet('/settings');
  });

  await step('тема и язык переключаются и возвращаются', owner, async () => {
    await owner.goto(`${SITE}/settings/appearance`);
    await owner.getByRole('tab', { name: 'Тоҷикӣ' }).click();
    await expect(owner.getByRole('heading', { name: 'Танзимот' }).first()).toBeAttached();
    await owner.getByRole('tab', { name: 'Русский' }).click();
    await owner.getByRole('tab', { name: 'Тёмное' }).click();
    await expect(owner.locator('html')).toHaveClass(/dark/);
  });

  await step('данные магазина сохраняются', owner, async () => {
    await owner.goto(`${SITE}/settings/store`);
    await owner.getByLabel('Телефон').fill(`ТЕСТ ${TAG}`);
    await owner.getByRole('button', { name: 'Сохранить' }).click();
    await toast(owner, 'Сохранено');
    equal((await apiGet('/settings')).storePhone, `ТЕСТ ${TAG}`, 'телефон на сервере');
  });

  await step('чек и лимиты сохраняются', owner, async () => {
    await owner.goto(`${SITE}/settings/receipt`);
    await expect(owner.getByLabel('Максимальная скидка кассира')).toHaveValue(
      String(storeBefore.cashierMaxDiscountBasisPoints / 100),
    );
    await owner.getByLabel('Подпись в чеке').fill(`ТЕСТ подпись ${TAG}`);
    await owner.getByRole('button', { name: 'Сохранить' }).click();
    await toast(owner, 'Сохранено');
    const saved = await apiGet('/settings');
    equal(saved.receiptFooter, `ТЕСТ подпись ${TAG}`, 'подпись на сервере');
    equal(saved.storePhone, `ТЕСТ ${TAG}`, 'телефон не затёрт');
  });

  await step('банк: добавить, переименовать', owner, async () => {
    await owner.goto(`${SITE}/settings/payments`);
    await owner.getByRole('textbox', { name: 'Добавить способ' }).fill(BANK);
    await owner.getByRole('button', { name: 'Добавить способ' }).click();
    const list = owner.getByRole('list', { name: 'Способы безнала' });
    await expect(list.getByText(BANK, { exact: true })).toBeVisible();
    await owner.getByRole('button', { name: `Переименовать: ${BANK}` }).click();
    const input = owner.getByRole('textbox', { name: 'Переименовать' });
    await input.fill(BANK2);
    await input.press('Enter');
    await expect(list.getByText(BANK2, { exact: true })).toBeVisible();
  });

  await step('сотрудник: новый кассир', owner, async () => {
    await owner.goto(`${SITE}/settings/employees`);
    await owner.getByRole('button', { name: /^Добавить$/ }).click();
    const form = dialog(owner);
    await form.getByLabel('Имя и фамилия').fill(CASHIER_NAME);
    await form.getByLabel('Логин').fill(CASHIER_LOGIN);
    await form.getByLabel('Пароль').fill(CASHIER_PASSWORD);
    await form.getByRole('button', { name: 'Сохранить' }).click();
    await expect(owner.getByText(CASHIER_NAME)).toBeVisible();
  });

  await step('сотрудник: смена пароля с проверкой простого пароля', owner, async () => {
    await owner.getByRole('button', { name: `Сменить пароль: ${CASHIER_NAME}` }).click();
    const form = dialog(owner);
    await form.getByLabel('Новый пароль').fill('12345678');
    await expect(form.getByText('Слишком простой пароль')).toBeVisible();
    await form.getByLabel('Новый пароль').fill(CASHIER_PASSWORD2);
    await form.getByLabel('Повторите пароль').fill(CASHIER_PASSWORD2);
    await form.getByRole('button', { name: 'Сохранить' }).click();
    await toast(owner, 'Пароль изменён');
  });

  // ═══ Владелец: товары ═════════════════════════════════════════════════
  section('Владелец: товары, категории, штрихкоды');

  await step('товар А без штрихкода + новая категория', owner, async () => {
    await owner.goto(`${SITE}/products`);
    await owner.getByRole('button', { name: /Новый товар/ }).click();
    const form = dialog(owner);
    await expect(form.getByLabel('Штрихкод', { exact: true })).toBeFocused();
    await form.getByLabel('Название', { exact: true }).fill(NAME_A);
    await form.getByRole('button', { name: /Новая категория|Категорий пока нет/ }).click();
    await form.getByLabel('Новая категория').fill(CATEGORY);
    await form.getByRole('button', { name: 'Сохранить' }).first().click();
    await toast(owner, 'Категория создана');
    await form.getByLabel('Цена продажи').fill('100');
    await form.getByLabel('Закупочная цена').fill('60');
    await form.getByLabel('Остаток', { exact: true }).fill('10');
    await form.getByLabel('Минимальный остаток').fill('2');
    await form.getByRole('button', { name: 'Сохранить' }).last().click();
    await expect(form).toBeHidden({ timeout: 15_000 });
    const saved = await product(NAME_A);
    equal(saved.barcode.startsWith('200'), true, 'свой штрихкод 200…');
    equal(saved.barcodeGenerated, true, 'метка «Свой код»');
    equal(saved.categoryNameRu, CATEGORY, 'категория');
    equal(saved.stock, 10, 'остаток');
  });

  await step('товар Б с заводским штрихкодом', owner, async () => {
    await owner.getByRole('button', { name: /Новый товар/ }).click();
    const form = dialog(owner);
    await form.getByLabel('Штрихкод', { exact: true }).fill(BARCODE_B);
    await form.getByLabel('Штрихкод', { exact: true }).press('Enter');
    await expect(form.getByLabel('Название', { exact: true })).toBeFocused();
    await form.getByLabel('Название', { exact: true }).fill(NAME_B);
    await form.getByLabel('Цена продажи').fill('80');
    await form.getByRole('button', { name: 'Сохранить' }).last().click();
    await expect(form).toBeHidden({ timeout: 15_000 });
    const saved = await product(NAME_B);
    equal(saved.barcode, BARCODE_B, 'заводской штрихкод');
    equal(saved.stock, 0, 'остаток');
  });

  await step('дубль штрихкода предупреждает сразу', owner, async () => {
    await owner.getByRole('button', { name: /Новый товар/ }).click();
    const form = dialog(owner);
    await form.getByLabel('Штрихкод', { exact: true }).fill(BARCODE_B);
    await form.getByLabel('Штрихкод', { exact: true }).press('Enter');
    await expect(form.getByText(`Такой товар уже есть: ${NAME_B}`)).toBeVisible({ timeout: 15_000 });
    await owner.keyboard.press('Escape');
  });

  await step('таблица и карточка товара с закупкой и наценкой', owner, async () => {
    await openProducts(owner, `тест часы ${TAG}`);
    await productRow(owner, NAME_A).click();
    const details = owner.getByTestId('product-details');
    await expect(details.getByText('Закупочная цена')).toBeVisible();
    await expect(details.getByText('67 %')).toBeVisible();
    await owner.keyboard.press('Escape');
  });

  await step('правка товара: название и цена', owner, async () => {
    await productRow(owner, NAME_A).getByRole('button', { name: 'Изменить' }).click();
    const form = dialog(owner);
    await form.getByLabel('Название', { exact: true }).fill(NAME_A2);
    await form.getByLabel('Цена продажи').fill('120');
    await form.getByRole('button', { name: 'Сохранить' }).last().click();
    await expect(form).toBeHidden({ timeout: 15_000 });
    const saved = await product(NAME_A2);
    equal(saved.price, 12000, 'цена');
  });

  let barcodeA = '';
  await step('новый штрихкод товару', owner, async () => {
    const before = (await product(NAME_A2)).barcode;
    await openProducts(owner, `тест часы ${TAG}`);
    await productRow(owner, NAME_A2).getByRole('button', { name: 'Изменить' }).click();
    await dialog(owner).getByRole('button', { name: 'Сгенерировать новый штрихкод' }).click();
    await expect.poll(async () => (await product(NAME_A2)).barcode).not.toBe(before);
    barcodeA = (await product(NAME_A2)).barcode;
    await owner.keyboard.press('Escape');
  });

  await step('корректировка остатка 10 → 8, причина «Повреждено»', owner, async () => {
    await openProducts(owner, `тест часы ${TAG}`);
    await productRow(owner, NAME_A2).getByRole('button', { name: 'Остаток' }).click();
    const form = dialog(owner);
    await form.getByLabel('Новый остаток').fill('8');
    await form.getByRole('button', { name: 'Повреждено' }).click();
    await form.getByRole('button', { name: 'Сохранить' }).click();
    await expect(form).toBeHidden({ timeout: 15_000 });
    equal((await product(NAME_A2)).stock, 8, 'остаток');
    const movements = await apiGet(`/products/${(await product(NAME_A2)).id}/movements`);
    equal(movements[0].kind, 'ADJUSTMENT', 'последнее движение');
  });

  await step('печать этикетки: предпросмотр и отправка на печать', owner, async () => {
    await openProducts(owner, `тест часы ${TAG}`);
    await productRow(owner, NAME_A2).getByRole('button', { name: 'Печать' }).click();
    const form = dialog(owner);
    await expect(form.getByRole('heading', { name: 'Печать этикетки' })).toBeVisible();
    await form.getByRole('button', { name: 'Печать', exact: true }).click();
    equal(await owner.evaluate(() => window.__printRequested ?? 0) > 0, true, 'окно печати');
    await owner.keyboard.press('Escape');
  });

  // ═══ Владелец: приход ═════════════════════════════════════════════════
  section('Владелец: приход');

  await step('приход двух товаров пересчитывает остаток и себестоимость', owner, async () => {
    await owner.goto(`${SITE}/purchases`);
    await owner.getByRole('button', { name: /Новый приход/ }).click();
    const form = dialog(owner);
    for (const [query, name] of [
      [`тест часы ${TAG}`, NAME_A2],
      [`тест ремешок ${TAG}`, NAME_B],
    ]) {
      await form.getByRole('button', { name: 'Позиция', exact: true }).click();
      const picker = dialog(owner);
      await picker.getByRole('textbox', { name: 'Поиск' }).fill(query);
      await picker.getByRole('button', { name: new RegExp(name) }).first().click();
    }
    await form.getByLabel('Количество').nth(0).fill('2');
    await form.getByLabel('Закупочная цена').nth(0).fill('72');
    await form.getByLabel('Количество').nth(1).fill('5');
    await form.getByLabel('Закупочная цена').nth(1).fill('50');
    await form.getByRole('button', { name: 'Провести' }).click();
    await toast(owner, 'Товар оприходован');
    const a = await product(NAME_A2);
    const b = await product(NAME_B);
    equal(a.stock, 10, 'остаток А');
    // (8 × 60 + 2 × 72) / 10 = 62.40
    equal(a.averageCost, 6240, 'себестоимость А');
    equal(b.stock, 5, 'остаток Б');
    equal(b.averageCost, 5000, 'себестоимость Б');
  });

  // ═══ Кассир ═══════════════════════════════════════════════════════════
  section(`Кассир (${cashierPhone ? 'телефон' : 'компьютер'})`);

  await step('кассир входит новым паролем', cashier, async () => {
    await login(cashier, CASHIER_LOGIN, CASHIER_PASSWORD2);
  });

  await step('кассир задаёт PIN, блокирует экран и входит по PIN', cashier, async () => {
    await cashier.goto(`${SITE}/shift`);
    await cashier.getByRole('button', { name: /Задать PIN/ }).click();
    for (const digit of PIN) await dialog(cashier).getByRole('button', { name: digit, exact: true }).click();
    await dialog(cashier).getByRole('button', { name: 'Сохранить' }).click();
    await toast(cashier, 'PIN сохранён');
    await cashier.getByRole('button', { name: 'Заблокировать' }).click();
    await cashier.getByRole('button', { name: '1', exact: true }).waitFor();
    for (const digit of '0000') await cashier.getByRole('button', { name: digit, exact: true }).click();
    await expect(cashier.getByText('Неверный PIN')).toBeVisible();
    for (const digit of PIN) await cashier.getByRole('button', { name: digit, exact: true }).click();
    await expect(cashier).not.toHaveURL(/\/login/, { timeout: 15_000 });
  });

  await step('кассир не видит отчёты, приход и закупочные цены', cashier, async () => {
    await cashier.goto(`${SITE}/reports`);
    await expect(cashier).not.toHaveURL(/\/reports/);
    const list = await (
      await fetch(`${API}/api/products?search=${encodeURIComponent(NAME_A2)}`, {
        headers: {
          Authorization: `Bearer ${await cashier.evaluate(() => localStorage.getItem('chrono.accessToken'))}`,
        },
      })
    ).json();
    equal(list[0]?.averageCost, undefined, 'закупочная цена у кассира');
  });

  await step('открытие смены со 100.00', cashier, async () => {
    await cashier.goto(`${SITE}/shift`);
    await cashier.getByLabel('Наличные на начало').fill('100');
    await cashier.getByRole('button', { name: 'Открыть смену' }).click();
    await expect(cashier.getByText('Должно быть в кассе')).toBeVisible({ timeout: 15_000 });
  });

  await step('новый товар появляется на кассе без перезагрузки', cashier, async () => {
    await cashier.goto(SITE);
    await toCatalog(cashier);
    await cashier.getByRole('textbox', { name: 'Поиск' }).first().fill(`тест новинка ${TAG}`);
    await expect(cashier.getByText('Ничего не найдено')).toBeVisible({ timeout: 15_000 });
    const response = await fetch(`${API}/api/products`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ nameRu: NAME_C, price: 5000, stock: 1 }),
    });
    equal(response.status, 201, 'создание товара');
    await expect(cashier.getByRole('button', { name: new RegExp(NAME_C) })).toBeVisible({
      timeout: 10_000,
    });
  });

  let receipt1 = 0;
  await step('продажа 1: наличными, 2 × 120.00, получено 300 — сдача 60', cashier, async () => {
    // Владелец держит открытой таблицу товаров: остаток должен смениться сам.
    await openProducts(owner, `тест часы ${TAG}`);
    await cashier.goto(SITE);
    await addBySearch(cashier, `тест часы ${TAG}`, NAME_A2);
    await addBySearch(cashier, `тест часы ${TAG}`, NAME_A2);
    await toCart(cashier);
    await expect(cashier.getByText('240.00').first()).toBeVisible();
    await cashier.getByRole('button', { name: /^Оплатить/ }).first().click();
    const pay = dialog(cashier);
    await pay.getByLabel('Получено').fill('300');
    await expect(pay.getByText('60.00').first()).toBeVisible();
    await pay.getByRole('button', { name: /^Оплатить/ }).click();
    const number = cashier.getByText(/Чек № (\d+)/).first();
    await expect(number).toBeVisible({ timeout: 15_000 });
    receipt1 = Number((await number.innerText()).match(/\d+/)[0]);
    await expect(cashier.locator('#receipt-printable').getByText('60.00').first()).toBeVisible();
    await dialog(cashier).getByRole('button', { name: 'Печать' }).click();
    await cashier.getByRole('button', { name: 'Новая продажа' }).click();
    equal((await product(NAME_A2)).stock, 8, 'остаток А после продажи');
  });

  await step('остаток сменился у владельца без перезагрузки', owner, async () => {
    await expect(productRow(owner, NAME_A2).getByText('8 шт.')).toBeVisible({ timeout: 10_000 });
  });

  await step('скрытый банк не виден кассиру', owner, async () => {
    await owner.goto(`${SITE}/settings/payments`);
    await owner.getByRole('switch', { name: new RegExp(`Скрыть: ${BANK2}`) }).click();
    await expect(owner.getByText('Скрыт').first()).toBeVisible();
  });

  await step(
    cashierPhone ? 'продажа 2: безнал на Alif' : 'продажа 2: USB-сканером, безнал на Alif',
    cashier,
    async () => {
      const alifBefore = await shiftChannel(cashier, 'Alif');
      await cashier.goto(SITE);
      if (cashierPhone) {
        await addBySearch(cashier, `тест ремешок ${TAG}`, NAME_B);
      } else {
        await expect(cashier.getByRole('textbox', { name: 'Поиск' }).first()).toBeVisible();
        await cashier.waitForTimeout(500);
        await cashier.keyboard.type(BARCODE_B, { delay: 5 });
        await cashier.keyboard.press('Enter');
      }
      await toCart(cashier);
      await expect(cashier.getByText(NAME_B).first()).toBeVisible();
      await cashier.getByRole('button', { name: /^Оплатить/ }).first().click();
      const pay = dialog(cashier);
      await pay.getByRole('button', { name: 'Безналичный', exact: true }).click();
      const banks = pay.getByRole('group', { name: 'Куда пришли деньги?' });
      await expect(banks.getByRole('button', { name: BANK2 })).toHaveCount(0);
      await expect(pay.getByRole('button', { name: /^Оплатить/ })).toBeDisabled();
      await banks.getByRole('button', { name: 'Alif' }).click();
      await pay.getByRole('button', { name: /^Оплатить/ }).click();
      await expect(cashier.getByText(/Чек № \d+/).first()).toBeVisible({ timeout: 15_000 });
      await expect(cashier.getByText('Безналичный · Alif')).toBeVisible();
      await cashier.getByRole('button', { name: 'Новая продажа' }).click();
      equal(await shiftChannel(cashier, 'Alif'), alifBefore + 80, 'Alif в смене');
    },
  );

  await step('продажа 3: скидка 10 % на чек, 50 наличными + остаток на Карту DC', cashier, async () => {
    await cashier.goto(SITE);
    await addBySearch(cashier, `тест часы ${TAG}`, NAME_A2);
    await addBySearch(cashier, `тест ремешок ${TAG}`, NAME_B);
    await toCart(cashier);
    await cashier.getByRole('button', { name: 'Скидка на чек' }).click();
    await dialog(cashier).getByRole('button', { name: '10%' }).click();
    await dialog(cashier).getByRole('button', { name: 'Подтвердить' }).click();
    // 120 + 80 = 200, минус 10 % = 180.
    await expect(cashier.getByText('180.00').first()).toBeVisible();
    await cashier.getByRole('button', { name: /^Оплатить/ }).first().click();
    const pay = dialog(cashier);
    await pay.getByRole('button', { name: /Наличные \+ Безналичный/ }).click();
    await pay.getByLabel('Наличными').fill('50');
    await pay
      .getByRole('group', { name: 'Куда пришли деньги?' })
      .getByRole('button', { name: 'Карта DC' })
      .click();
    await expect(pay.getByText('Безналичный · Карта DC')).toBeVisible();
    await pay.getByRole('button', { name: /^Оплатить/ }).click();
    await expect(cashier.getByText(/Чек № \d+/).first()).toBeVisible({ timeout: 15_000 });
    const printed = cashier.locator('#receipt-printable');
    await expect(printed.getByText('130.00', { exact: true })).toBeVisible();
    await cashier.getByRole('button', { name: 'Новая продажа' }).click();
  });

  await step('скидка сверх лимита: чек не сохранился, корзина возвращается со скидкой', cashier, async () => {
    await cashier.goto(SITE);
    await addBySearch(cashier, `тест ремешок ${TAG}`, NAME_B);
    await toCart(cashier);
    await cashier.getByRole('button', { name: 'Скидка на чек' }).click();
    await dialog(cashier).getByRole('button', { name: '20%' }).click();
    await dialog(cashier).getByRole('button', { name: 'Подтвердить' }).click();
    await cashier.getByRole('button', { name: /^Оплатить/ }).first().click();
    await dialog(cashier).getByRole('button', { name: /^Оплатить/ }).click();
    await expect(cashier.getByRole('heading', { name: 'Чек не сохранился' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(cashier.getByText(/Скидка больше разрешённой/)).toBeVisible();
    await cashier.getByRole('button', { name: 'Вернуть в корзину' }).click();
    await toCart(cashier);
    // 80 минус 20 % — корзина вернулась вместе со скидкой.
    await expect(cashier.getByText('64.00').first()).toBeVisible();
    await cashier.getByRole('button', { name: 'Очистить' }).click();
    await expect(cashier.getByText('Корзина пуста')).toBeVisible();
  });

  await step('частичный возврат: 1 из 2 в чеке 1 — 120.00 назад, товар на складе', cashier, async () => {
    const stockBefore = (await product(NAME_A2)).stock;
    await cashier.goto(`${SITE}/sales`);
    await cashier.getByRole('button', { name: new RegExp(`Чек № ${receipt1}\\b`) }).click();
    await dialog(cashier).getByRole('button', { name: 'Возврат' }).click();
    const form = dialog(cashier);
    await form.getByRole('button', { name: 'Количество +1' }).first().click();
    await expect(form.getByText('120.00').first()).toBeVisible();
    await form.getByLabel('Причина возврата').fill('ТЕСТ не подошёл');
    await form.getByRole('button', { name: 'Оформить возврат' }).click();
    await toast(cashier, 'Возврат оформлен');
    equal((await product(NAME_A2)).stock, stockBefore + 1, 'остаток после возврата');
    await cashier.keyboard.press('Escape');
  });

  await step('продажа в долг: 120.00, сразу 20 наличными, остальное — долг клиента', cashier, async () => {
    await cashier.goto(SITE);
    await addBySearch(cashier, `тест часы ${TAG}`, NAME_A2);
    await toCart(cashier);
    await cashier.getByRole('button', { name: /^Оплатить/ }).first().click();
    const pay = dialog(cashier);
    await pay.getByRole('button', { name: 'В долг', exact: true }).click();
    // Без имени и телефона долг не оформляется.
    await pay.getByRole('button', { name: /^В долг ·/ }).click();
    await expect(pay.getByText('Укажите имя клиента')).toBeVisible();
    await pay.getByLabel('Имя клиента').fill(DEBTOR);
    await pay.getByLabel('Телефон клиента').fill(`+992 90 ${TAG}`);
    await pay.getByLabel('Оплачено сразу').fill('20');
    await pay.getByRole('button', { name: /^В долг · 100\.00/ }).click();
    await expect(cashier.getByTestId('sale-debt')).toContainText('100.00', { timeout: 15_000 });
    await expect(dialog(cashier).getByText(/^Чек № \d+$/).first()).toBeVisible({ timeout: 15_000 });
    await cashier.getByRole('button', { name: 'Новая продажа' }).click();
    const list = await apiGet(`/debts?search=${encodeURIComponent(DEBTOR)}`);
    equal(list.debts[0]?.remaining, 10_000, 'остаток долга');
    equal(list.debts[0]?.prepaid, 2_000, 'предоплата');
  });

  await step('погашение: 30 наличными, остаток 70 на Alif — долг закрыт', cashier, async () => {
    await cashier.goto(`${SITE}/debts`);
    await cashier.getByRole('textbox', { name: 'Имя или телефон' }).fill(DEBTOR);
    await expect(cashier.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
    await cashier.getByTestId('debt-row').filter({ hasText: DEBTOR }).click();
    const details = cashier.getByTestId('debt-details');
    await expect(details.getByText(NAME_A2)).toBeVisible();
    await cashier.getByRole('button', { name: 'Погасить', exact: true }).click();
    const repay = cashier.getByRole('dialog', { name: 'Погашение долга' });
    await repay.getByLabel('Сумма').fill('30');
    await repay.getByRole('button', { name: /^Погасить · 30\.00/ }).click();
    await toast(cashier, 'Оплата принята');
    await cashier.getByRole('button', { name: 'Погасить', exact: true }).click();
    await repay.getByRole('tab', { name: 'Безналичный' }).click();
    await repay.getByRole('button', { name: 'Alif' }).click();
    await repay.getByRole('button', { name: 'Весь остаток' }).click();
    await repay.getByRole('button', { name: /^Погасить · 70\.00/ }).click();
    await toast(cashier, 'Долг погашен полностью');
    await expect(details.getByText('Погашен', { exact: true })).toBeVisible();
    await cashier.keyboard.press('Escape');
  });

  await step('смена сходится: 100 + 240 + 50 − 120 + 20 + 30 = 320 в кассе, безнал по банкам', cashier, async () => {
    await cashier.goto(`${SITE}/shift`);
    await expect(cashier.getByText('320.00').first()).toBeVisible({ timeout: 15_000 });
    equal(await shiftChannel(cashier, 'Карта DC'), 130, 'Карта DC в смене');
    equal(await shiftChannel(cashier, 'Alif'), 80, 'Alif в смене');
    const debtStat = cashier.getByTestId('debt-stat');
    await expect(debtStat.getByText('100.00').first()).toBeVisible();
    await expect(debtStat.locator('li').filter({ hasText: 'Alif' })).toContainText('70.00');
  });

  await step('история продаж кассира — только свои чеки', cashier, async () => {
    const token = await cashier.evaluate(() => localStorage.getItem('chrono.accessToken'));
    const sales = await (
      await fetch(`${API}/api/sales`, { headers: { Authorization: `Bearer ${token}` } })
    ).json();
    equal(sales.length, 4, 'чеков у кассира');
  });

  await step('закрытие смены: расхождений нет, Z-отчёт', cashier, async () => {
    await cashier.getByRole('button', { name: 'Закрыть смену', exact: true }).click();
    const form = dialog(cashier);
    await form.getByLabel('Наличные по факту').fill('320');
    await expect(form.getByText('Расхождений нет')).toBeVisible();
    await form.getByRole('button', { name: 'Закрыть смену' }).click();
    await expect(
      cashier.getByRole('dialog').getByRole('heading', { name: 'Итоги смены' }),
    ).toBeVisible({ timeout: 15_000 });
    await dialog(cashier).getByRole('button', { name: 'Закрыть', exact: true }).click();
    await expect(cashier.getByRole('button', { name: 'Открыть смену' })).toBeVisible();
  });

  // ═══ Владелец: отчёты, продажи, сотрудники, архив ═════════════════════
  section('Владелец: отчёты, история, архив, уборка');

  await step('отчёт по кассиру сходится: 4 чека, выручка 620, возврат 120', owner, async () => {
    const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
    const stats = await apiGet(`/reports/cashiers?from=${today}&to=${today}`);
    const row = stats.find((entry) => entry.cashierName === CASHIER_NAME);
    equal(row?.salesCount, 4, 'чеков');
    equal(row?.revenue, 62_000, 'выручка');
    equal(row?.returnsTotal, 12_000, 'возвраты');
    await owner.goto(`${SITE}/reports`);
    await owner.getByRole('button', { name: new RegExp(CASHIER_NAME) }).click();
    await expect(owner.getByTestId('cashier-details').getByText('620.00')).toBeVisible();
    await owner.keyboard.press('Escape');
  });

  await step('владелец видит чеки кассира с прибылью', owner, async () => {
    await owner.goto(`${SITE}/sales`);
    await owner.getByRole('textbox', { name: 'Найти по номеру чека' }).fill(String(receipt1));
    await expect(owner.getByText(/Прибыль:/).first()).toBeVisible({ timeout: 15_000 });
  });

  await step('сброс PIN и отключение кассира — войти он больше не может', owner, async () => {
    await owner.goto(`${SITE}/settings/employees`);
    await owner.getByRole('button', { name: `Сбросить PIN: ${CASHIER_NAME}` }).click();
    await toast(owner, 'Сбросить PIN');
    const row = owner.locator('li').filter({ hasText: CASHIER_NAME });
    await row.getByRole('switch').click();
    await expect(row.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    const response = await fetch(`${API}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: CASHIER_LOGIN, password: CASHIER_PASSWORD2 }),
    });
    equal(response.status, 401, 'вход отключённого');
  });

  await step('архив: товар уходит с кассы и возвращается из архива', owner, async () => {
    await openProducts(owner, `тест ремешок ${TAG}`);
    await productRow(owner, NAME_B).getByRole('button', { name: 'Изменить' }).click();
    await dialog(owner).getByRole('button', { name: 'В архив' }).click();
    await expect(productRow(owner, NAME_B)).toHaveCount(0);
    equal((await product(NAME_B)).archived, true, 'в архиве');
    await owner.getByRole('button', { name: 'Фильтры' }).click();
    await owner.getByText('Показать архив').click();
    await productRow(owner, NAME_B).getByRole('button', { name: 'Изменить' }).click();
    await dialog(owner).getByRole('button', { name: 'Вернуть из архива' }).click();
    await toast(owner, 'снова в продаже');
    equal((await product(NAME_B)).archived, false, 'вернулся из архива');
  });
} finally {
  // ═══ Уборка: всё тестовое — прочь, данные магазина — как были ═════════
  section('Уборка');
  await step('тестовые товары — в архив', owner, async () => {
    for (const name of [NAME_A2, NAME_B, NAME_C]) {
      const item = await product(name).catch(() => null);
      if (item && !item.archived) {
        await fetch(`${API}/api/products/${item.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${ownerToken}` },
        });
      }
    }
  });
  await step('тестовый банк удалён', owner, async () => {
    const channels = await apiGet('/payment-channels');
    const bank = channels.find((channel) => channel.name === BANK2 || channel.name === BANK);
    if (bank) {
      const response = await fetch(`${API}/api/payment-channels/${bank.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      equal(response.status, 200, 'удаление банка');
    }
  });
  await step('тестовая категория удалена', owner, async () => {
    const categories = await apiGet('/categories');
    const category = categories.find((entry) => entry.nameRu === CATEGORY);
    if (category) {
      await fetch(`${API}/api/categories/${category.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
    }
  });
  await step('данные магазина возвращены', owner, async () => {
    if (!storeBefore) return;
    const response = await fetch(`${API}/api/settings`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        storeName: storeBefore.storeName,
        storeAddress: storeBefore.storeAddress,
        storePhone: storeBefore.storePhone,
        receiptFooter: storeBefore.receiptFooter,
        cashierMaxDiscountBasisPoints: storeBefore.cashierMaxDiscountBasisPoints,
        lowStockThreshold: storeBefore.lowStockThreshold,
      }),
    });
    equal(response.status, 200, 'возврат настроек');
  });

  await browser.close();

  console.log(`\n${'═'.repeat(60)}`);
  console.log(`Пройдено: ${passed}   Провалено: ${failures.length}`);
  for (const failure of failures) console.log(`  · ${failure}`);
  console.log(browserErrors.length ? `Ошибки браузера:\n  ${browserErrors.join('\n  ')}` : 'Ошибок в браузере нет');
  console.log('═'.repeat(60));
  process.exitCode = failures.length || browserErrors.length ? 1 : 0;
}
