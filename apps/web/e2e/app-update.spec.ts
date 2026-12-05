import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { OWNER_STATE } from './helpers';

/**
 * Выход новой версии, пока вкладка открыта.
 *
 * Каждая выкладка меняет имена файлов разделов, и вкладка, открытая до неё,
 * просила файл, которого на сайте уже нет, — и падала на английскую страницу
 * «Unexpected Application Error». Здесь это воспроизводится подменой
 * ответов: файл раздела «не найден», version.json говорит о новой версии.
 */
test.use({ storageState: OWNER_STATE });

/** Ссылка раздела: внизу на телефоне, сбоку на компьютере. */
function section(page: Page, testInfo: TestInfo, name: string) {
  const nav = testInfo.project.name === 'mobile' ? page.locator('nav').last() : page.locator('aside nav');
  return nav.getByRole('link', { name, exact: true });
}

/** На сайте уже другая версия, чем запущена во вкладке. */
async function newVersionOut(page: Page) {
  await page.route('**/version.json*', (route) =>
    route.fulfill({ json: { version: 'e2e-новая-версия' } }),
  );
}

/** Файл модуля не найден — как файл старой версии после выкладки. */
async function missingOnce(page: Page, pattern: string) {
  let missed = false;
  await page.route(pattern, (route) => {
    if (missed) return route.continue();
    missed = true;
    return route.fulfill({ status: 404, body: 'The page could not be found' });
  });
}

/** Метка в window: после настоящей перезагрузки её нет. */
const mark = (page: Page) => page.evaluate(() => ((window as { mark?: true }).mark = true));
const wasReloaded = (page: Page) => page.evaluate(() => (window as { mark?: true }).mark !== true);

test('файл раздела не нашёлся, а вышла новая версия — раздел открывается после перезагрузки', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await expect(section(page, testInfo, 'Товары')).toBeVisible();
  await newVersionOut(page);
  await missingOnce(page, '**/src/pages/products/ProductsPage.tsx*');
  await mark(page);

  await section(page, testInfo, 'Товары').click();

  await expect(page.getByRole('heading', { name: 'Товары', exact: true })).toBeVisible();
  expect(await wasReloaded(page)).toBe(true);
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByText('Приложение обновлено')).toBeVisible();
  await expect(page.getByText('Unexpected Application Error')).toHaveCount(0);
});

test('файл раздела не загрузился без новой версии — свой экран и «Обновить»', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await expect(section(page, testInfo, 'Товары')).toBeVisible();
  // Нет связи: ни раздела, ни version.json.
  await page.route('**/version.json*', (route) => route.abort());
  await page.route('**/src/pages/products/ProductsPage.tsx*', (route) =>
    route.fulfill({ status: 404, body: 'The page could not be found' }),
  );
  await mark(page);

  await section(page, testInfo, 'Товары').click();

  await expect(page.getByText('Раздел не загрузился')).toBeVisible();
  await expect(page.getByText('Unexpected Application Error')).toHaveCount(0);
  expect(await wasReloaded(page)).toBe(false);
  // Меню на месте: можно уйти в другой раздел.
  await expect(section(page, testInfo, 'Продажи')).toBeVisible();

  // Связь вернулась.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.getByRole('button', { name: 'Обновить' }).click();
  await expect(page.getByRole('heading', { name: 'Товары', exact: true })).toBeVisible();
});

test('ошибка в коде раздела — «Что-то пошло не так» и «На Кассу»', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(section(page, testInfo, 'Продажи')).toBeVisible();
  await page.route('**/src/pages/sales/SalesPage.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: 'throw new Error("ошибка для проверки экрана");',
    }),
  );

  await section(page, testInfo, 'Продажи').click();

  await expect(page.getByText('Что-то пошло не так')).toBeVisible();
  await expect(page.getByText('ошибка для проверки экрана')).toHaveCount(0);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.getByRole('button', { name: 'На Кассу' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Что-то пошло не так')).toHaveCount(0);
  await expect(section(page, testInfo, 'Продажи')).toBeVisible();
});

test('графики отчётов после выкладки — перезагрузка, а не ошибка', async ({ page }) => {
  await newVersionOut(page);
  await missingOnce(page, '**/src/pages/reports/ReportCharts.tsx*');
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Отчёты', exact: true })).toBeVisible();
  await expect(page.getByText('Приложение обновлено')).toBeVisible();
  await expect(page.getByText('Что-то пошло не так')).toHaveCount(0);
});
