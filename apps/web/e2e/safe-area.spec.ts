import { expect, test, type Page } from '@playwright/test';
import {
  CASHIER_STATE,
  OWNER_STATE,
  emulateInsets,
  ensureShiftOpen,
  insetsFor,
  type Insets,
} from './helpers';

/**
 * Строка телефона с часами и батареей.
 *
 * В установленном на iPhone приложении она лежит поверх экрана, и всё, что
 * оказалось под ней, не нажать: касание открывает шторку телефона. Так было
 * с «+» в «Товарах» и «Сканировать» на кассе. Браузер проверок умеет задавать
 * выступы экрана, поэтому здесь они как на iPhone с «островом» — 59 px сверху
 * и 34 px снизу, а на компьютерной ширине — как на планшете.
 *
 * Под строкой с часами должна лежать только подложка: ни кнопки, ни поля,
 * ни заголовка — и сразу после открытия раздела, и после прокрутки.
 */

/**
 * Что нажимается в зоне часов. Пустой список — под часами только подложка.
 *
 * Проверяется двумя способами: что лежит под пальцем в самой зоне и не
 * заходит ли в неё верхом какая-нибудь кнопка, поле или заголовок.
 */
function underStatusBar(page: Page, top: number): Promise<string[]> {
  return page.evaluate((zone) => {
    const describe = (element: Element) => {
      const text = (element.getAttribute('aria-label') ?? element.textContent ?? '')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 40);
      return `<${element.tagName.toLowerCase()}> «${text}»`;
    };
    const isBackdrop = (element: Element | null) => Boolean(element?.closest('[data-status-bar]'));
    const found = new Set<string>();

    for (let y = 2; y < zone; y += 6) {
      for (let x = 8; x < window.innerWidth; x += 24) {
        const element = document.elementFromPoint(x, y);
        if (element && !isBackdrop(element)) found.add(`под часами ${describe(element)}`);
      }
    }

    const controls = document.querySelectorAll(
      'button, a[href], input, select, textarea, [role=tab], h1',
    );
    for (const control of controls) {
      const rect = control.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.bottom <= 0.5 || rect.top >= zone - 0.5) continue;
      // Часть элемента в зоне часов должна быть закрыта подложкой: тогда он
      // просто уехал под неё при прокрутке.
      const x = Math.min(window.innerWidth - 1, Math.max(0, rect.left + rect.width / 2));
      const y = Math.min(zone - 1, Math.max(0, rect.top) + 1);
      if (!isBackdrop(document.elementFromPoint(x, y))) {
        found.add(`заходит под часы ${describe(control)}`);
      }
    }
    return [...found];
  }, top);
}

/**
 * Дожидается, пока окно или список встанет на место: окно выезжает снизу, и
 * замер посреди движения показал бы не то место, где его увидит кассир.
 */
async function settled(page: Page, role: 'dialog' | 'listbox') {
  const element = page.getByRole(role);
  await expect(element).toBeVisible();
  await element.evaluate((node) =>
    Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );
  return element;
}

/** Открывает раздел и дожидается, пока он нарисуется. */
async function openSection(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('main')).not.toBeEmpty();
  await page.waitForLoadState('networkidle');
}

async function expectClearOfStatusBar(page: Page, path: string, insets: Insets) {
  await openSection(page, path);
  await expect(page.locator('[data-status-bar]')).toHaveCSS('height', `${insets.top}px`);
  expect(await underStatusBar(page, insets.top), `${path}: сразу после открытия`).toEqual([]);

  const overflow = await page.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }));
  expect(overflow.x, `${path}: страница не едет вбок`).toBeLessThanOrEqual(0);
  // Отступ сверху не должен добавлять прокрутку там, где её не было.
  if (path === '/') expect(overflow.y, 'касса помещается в экран').toBeLessThanOrEqual(0);

  if (overflow.y > 40) {
    await page.evaluate(() => window.scrollTo(0, 600));
    // Шапка раздела прилипает ниже часов, а не под ними.
    const header = page.locator('header.sticky');
    if ((await header.count()) > 0) {
      await expect
        .poll(async () => Math.round((await header.first().boundingBox())?.y ?? -1))
        .toBe(insets.top);
    }
    expect(await underStatusBar(page, insets.top), `${path}: после прокрутки`).toEqual([]);
  }
}

test.describe('Строка с часами — владелец', () => {
  test.use({ storageState: OWNER_STATE });

  test('ни в одном разделе под часами нет кнопок и заголовков', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const insets = insetsFor(testInfo);
    await emulateInsets(page, insets);
    // С открытой сменой на кассе есть «Сканировать» и «По фото» — их и проверяем.
    await ensureShiftOpen(page);

    const sections = [
      '/',
      '/products',
      '/out-of-stock',
      '/sales',
      '/orders',
      '/debts',
      '/purchases',
      '/expenses',
      '/reports',
      '/settings',
      '/shift',
    ];
    for (const path of sections) {
      await test.step(path, () => expectClearOfStatusBar(page, path, insets));
    }
  });

  test('высокое окно не заходит под часы, крестик нажимается', async ({ page }, testInfo) => {
    const insets = insetsFor(testInfo);
    await emulateInsets(page, insets);
    await openSection(page, '/products');

    await page.getByRole('button', { name: /Новый товар/ }).click();
    const dialog = await settled(page, 'dialog');
    expect((await dialog.boundingBox())!.y).toBeGreaterThanOrEqual(insets.top + 4);

    await dialog.getByRole('button', { name: 'Закрыть окно' }).click();
    await expect(dialog).toBeHidden();
  });

  test('в конце списка последняя строка не уходит под нижнюю панель', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'Нижняя панель есть только на телефоне');
    const insets = insetsFor(testInfo);
    await emulateInsets(page, insets);
    await openSection(page, '/shift');

    const gap = await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const bar = [...document.querySelectorAll('nav')].find(
        (nav) => getComputedStyle(nav).position === 'fixed',
      )!;
      let lowest = 0;
      for (const element of document.querySelectorAll('main button, main a, main li, main p')) {
        const rect = element.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) lowest = Math.max(lowest, rect.bottom);
      }
      return bar.getBoundingClientRect().top - lowest;
    });
    // С домашней полоской панель выше на 34 px — отступ страницы растёт с ней.
    expect(gap).toBeGreaterThanOrEqual(16);
  });
});

test.describe('Строка с часами — кассир', () => {
  test.use({ storageState: CASHIER_STATE });

  test('касса, расходы и смена — под часами пусто', async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const insets = insetsFor(testInfo);
    await emulateInsets(page, insets);
    await ensureShiftOpen(page);

    for (const path of ['/', '/products', '/expenses', '/shift']) {
      await test.step(path, () => expectClearOfStatusBar(page, path, insets));
    }
  });
});

test.describe('Строка с часами — экран входа', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('язык и тема на экране входа — ниже часов, а не под ними', async ({ page }, testInfo) => {
    const insets = insetsFor(testInfo);
    await emulateInsets(page, insets);
    await page.goto('/login');
    await expect(page.getByLabel('Логин')).toBeVisible();

    await expect(page.locator('[data-status-bar]')).toHaveCSS('height', `${insets.top}px`);
    expect(await underStatusBar(page, insets.top)).toEqual([]);
  });
});

test.describe('Строка с часами — маленький телефон', () => {
  // Самый тесный случай: 568 px в высоту и список из десятка пунктов.
  test.use({ storageState: OWNER_STATE, viewport: { width: 320, height: 568 } });

  test('выпадающий список помещается под часами, последний пункт выбирается', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'Сценарий телефона');
    const insets = { top: 20, bottom: 0 };
    await emulateInsets(page, insets);
    await openSection(page, '/expenses');

    await page.getByTestId('new-expense').click();
    await settled(page, 'dialog');
    await page.getByTestId('expense-form').getByRole('combobox', { name: 'Статья' }).click();
    const list = await settled(page, 'listbox');

    const box = (await list.boundingBox())!;
    expect(box.y, 'список начинается под часами').toBeGreaterThanOrEqual(insets.top);
    expect(box.y + box.height, 'список не уходит за нижний край').toBeLessThanOrEqual(568);

    // Не поместившиеся пункты прокручиваются внутри списка.
    await page.getByRole('option', { name: 'Прочее', exact: true }).click();
    await expect(
      page.getByTestId('expense-form').getByRole('combobox', { name: 'Статья' }),
    ).toHaveText('Прочее');
  });
});
