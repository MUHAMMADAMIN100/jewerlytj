import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';

/** Файлы с сохранёнными сессиями, которые создаёт auth.setup.ts. */
export const OWNER_STATE = 'e2e/.auth/owner.json';
export const CASHIER_STATE = 'e2e/.auth/cashier.json';

/** Учётные записи из наполнения базы. */
export const ACCOUNTS = {
  owner: { login: 'admin', password: 'admin12345', name: 'Владелец магазина' },
  cashier: { login: 'kassir', password: 'kassir12345', name: 'Фарход Каримов', pin: '2468' },
};

/**
 * Ждёт появления элемента и говорит, дождался ли.
 *
 * Playwright-овский isVisible() проверяет состояние мгновенно и не ждёт
 * ничего. Сразу после перехода страница ещё не отрисована, поэтому такая
 * проверка отвечает «нет» на элемент, который появится через полсекунды, — и
 * тест молча пропускает половину сценария вместо того, чтобы упасть.
 */
async function appears(locator: Locator, timeout = 5000): Promise<boolean> {
  try {
    await locator.waitFor({ state: 'visible', timeout });
    return true;
  } catch {
    return false;
  }
}

/**
 * Вход по логину и паролю.
 *
 * Хранилище чистится перед входом: иначе тест подхватит сессию предыдущего и
 * проверит не тот сценарий.
 */
export async function login(page: Page, account: { login: string; password: string }) {
  await page.goto('/login');
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto('/login');

  await page.getByLabel('Логин').fill(account.login);
  await page.getByLabel('Пароль').fill(account.password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();

  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
}

/** Открывает смену, если она ещё не открыта. */
export async function ensureShiftOpen(page: Page, openingCash = '100') {
  await page.goto('/shift');
  await expect(page.getByRole('heading', { name: 'Смена', exact: true })).toBeVisible();

  const openButton = page.getByRole('button', { name: 'Открыть смену' });
  if (!(await appears(openButton))) return;

  await page.getByLabel('Наличные на начало').fill(openingCash);
  await openButton.click();
  await expect(page.getByText('Должно быть в кассе')).toBeVisible({ timeout: 15_000 });
}

/** Закрывает смену, если она открыта. Нужно для чистоты следующего теста. */
export async function ensureShiftClosed(page: Page) {
  await page.goto('/shift');
  await expect(page.getByRole('heading', { name: 'Смена', exact: true })).toBeVisible();

  const closeButton = page.getByRole('button', { name: 'Закрыть смену', exact: true });
  if (!(await appears(closeButton))) return;

  await closeButton.click();

  const closeDialog = page.getByRole('dialog').last();
  await closeDialog.getByLabel('Наличные по факту').fill('0');
  await closeDialog.getByRole('button', { name: 'Закрыть смену' }).click();

  /**
   * Z-отчёт закрывается кнопкой в подвале окна.
   *
   * Берётся последний диалог: в момент смены окон на странице мгновение
   * присутствуют оба — закрывающееся и открывающееся, — и обращение к
   * «диалогу» без уточнения становится неоднозначным. Раньше из-за этого
   * отчёт молча оставался открытым, а кнопка «Открыть смену» под ним
   * получала aria-hidden и переставала находиться.
   */
  const summary = page.getByRole('dialog').last();
  if (await appears(summary.getByRole('heading', { name: 'Итоги смены' }), 8000)) {
    await summary.getByRole('button', { name: 'Закрыть', exact: true }).click();
  }

  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Открыть смену' })).toBeVisible({
    timeout: 15_000,
  });
}

/**
 * Открывает вкладку каталога.
 *
 * На телефоне каталог и корзина — разные вкладки, на компьютере видны обе.
 * Кнопки переключения существуют только в мобильной вёрстке.
 */
export async function openCatalog(page: Page) {
  const tab = page.getByRole('button', { name: 'Товары', exact: true });
  if (await appears(tab, 1500)) await tab.click();
}

/** Переключается на корзину (на телефоне это отдельная вкладка). */
export async function openCart(page: Page) {
  const tab = page.getByRole('button', { name: /^Корзина/ });
  if (await appears(tab, 1500)) await tab.click();
}

/**
 * Дожидается готовности кассы.
 *
 * Проверять отсутствие надписи «Смена не открыта» недостаточно: такая
 * проверка проходит и на ещё не отрисованной странице. Ждать нужно
 * появления элемента, а не его отсутствия, иначе нажатия и «сканирование»
 * уходят в пустоту до того, как приложение смонтирует обработчики.
 */
export async function waitForPos(page: Page) {
  await expect(page.getByRole('button', { name: 'Сканировать' }).first()).toBeVisible({
    timeout: 20_000,
  });
}

/** Добавляет товар в корзину через поиск. */
export async function addProductBySearch(page: Page, query: string, exactName: string) {
  await page.goto('/');

  // Касса доступна только при открытой смене; если её нет, дальше идти
  // бессмысленно — пусть тест упадёт с понятным сообщением.
  await expect(page.getByText('Смена не открыта')).toBeHidden();

  await openCatalog(page);

  const search = page.getByRole('textbox', { name: 'Поиск' }).first();
  await expect(search).toBeVisible();
  await search.fill(query);

  const row = page.getByRole('button', { name: new RegExp(escapeRegExp(exactName)) }).first();
  await expect(row).toBeVisible();
  await row.click();
}

/**
 * Ищет товар на странице товаров и возвращает его карточку.
 *
 * Без ожидания отфильтрованного списка тест кликал по первой карточке
 * прошлого, ещё не обновлённого результата — и правил не тот товар. Здесь
 * дождались, что на экране осталась ровно нужная карточка.
 */
export async function findProductCard(page: Page, query: string, name: string) {
  const search = page.getByRole('textbox', { name: 'Поиск' }).first();
  await expect(search).toBeVisible();
  await search.fill(query);

  const card = page
    .getByTestId('product-card')
    .filter({ has: page.getByText(name, { exact: true }) });
  await expect(card).toBeVisible();

  // Устаревший список приглушён и не принимает нажатия — дожидаемся, когда
  // он снова станет активным.
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);

  return card;
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Выступы экрана: строка телефона с часами сверху и домашняя полоска снизу. */
export interface Insets {
  top: number;
  bottom: number;
}

/** Как на iPhone с «островом» — на телефоне, как на планшете — на компьютерной ширине. */
export const insetsFor = (testInfo: TestInfo): Insets =>
  testInfo.project.name === 'mobile' ? { top: 59, bottom: 34 } : { top: 24, bottom: 20 };

/** Задаёт выступы экрана. Вызывается до перехода на страницу. */
export async function emulateInsets(page: Page, insets: Insets) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setSafeAreaInsetsOverride', {
    insets: {
      top: insets.top,
      topMax: insets.top,
      bottom: insets.bottom,
      bottomMax: insets.bottom,
    },
  });
}

/**
 * Адрес API для подготовки данных в обход интерфейса. По умолчанию — локальный
 * бэкенд; E2E_API_URL направляет проверки на развёрнутый сервер.
 */
export const API = `${(process.env.E2E_API_URL ?? 'http://localhost:3010').replace(/\/$/, '')}/api`;

/** Токен владельца из сохранённой сессии: вход на сервере ограничен по частоте. */
function ownerToken(): string {
  const state = JSON.parse(readFileSync(OWNER_STATE, 'utf8')) as {
    origins: Array<{ localStorage: Array<{ name: string; value: string }> }>;
  };
  const entry = state.origins
    .flatMap((origin) => origin.localStorage)
    .find((item) => item.name === 'chrono.accessToken');
  if (!entry) throw new Error('В сессии владельца нет токена');
  return entry.value;
}

/** Запрос к API от имени владельца — подготовка данных в обход интерфейса. */
export async function ownerApi<T>(
  path: string,
  { method = 'GET', body }: { method?: string; body?: unknown } = {},
): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${ownerToken()}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/**
 * Оприходует товар через API, если его осталось меньше нужного.
 *
 * Тесты продают одни и те же товары сотни раз, и остаток в базе кончается —
 * касса такой товар в корзину не кладёт, и тест падал не по своей вине.
 */
export async function ensureStock(name: string, atLeast = 20): Promise<void> {
  const headers = { Authorization: `Bearer ${ownerToken()}`, 'Content-Type': 'application/json' };
  const response = await fetch(`${API}/products?search=${encodeURIComponent(name)}`, { headers });
  const products = (await response.json()) as Array<{ id: string; nameRu: string; stock: number }>;
  const product = products.find((item) => item.nameRu === name);
  if (!product) throw new Error(`Товар «${name}» не найден`);
  if (product.stock >= atLeast) return;

  const restock = await fetch(`${API}/purchases`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      supplier: 'Пополнение для проверок',
      items: [{ productId: product.id, quantity: atLeast * 2 - Math.max(0, product.stock), unitCost: 10_000 }],
    }),
  });
  if (!restock.ok) throw new Error(`Приход не проведён: ${restock.status}`);
}
