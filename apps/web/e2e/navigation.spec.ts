import { expect, test, type Page } from '@playwright/test';
import { CASHIER_STATE, OWNER_STATE, ensureShiftOpen } from './helpers';

/**
 * Нижняя панель телефона.
 *
 * Порядок вкладок задал владелец: Товары, Продажи, Касса, Заказы. Остальные
 * разделы — под «Ещё», там же «Смена»: у владельца их шесть, у кассира —
 * «Нет в наличии», «Долги», «Приход» и «Расход». У «Нет в наличии» — число
 * таких товаров, поэтому подпись сверяется по началу. В смену кассир
 * попадает и кружком с именем в строке поиска на кассе. На компьютере —
 * боковое меню.
 */

/** Нижняя панель — последняя навигация на странице, пока не открыто «Ещё». */
const bottomTabs = (page: Page) =>
  page.locator('nav').last().locator(':scope > a, :scope > button');

const onlyOnPhone = (projectName: string) =>
  test.skip(projectName !== 'mobile', 'Нижняя панель есть только на телефоне');

test.describe('Нижняя панель владельца', () => {
  test.use({ storageState: OWNER_STATE });

  test('Товары, Продажи, Касса, Заказы и «Ещё»', async ({ page }, testInfo) => {
    onlyOnPhone(testInfo.project.name);
    await page.goto('/products');

    // Подпись в конце: у «Кассы» перед ней может стоять счётчик корзины.
    await expect(bottomTabs(page)).toHaveText([
      /Товары$/,
      /Продажи$/,
      /Касса$/,
      /Заказы$/,
      /Ещё$/,
    ]);

    await page.locator('nav').last().getByRole('button', { name: 'Ещё' }).click();
    const sheet = page.getByRole('dialog', { name: 'Ещё' });
    // Перед «Сменой» — буква аватара, поэтому сверяется конец строки.
    await expect(sheet.getByRole('link')).toHaveText([
      /^Нет в наличии\d*$/,
      'Долги',
      'Приход',
      'Расход',
      'Отчёты',
      'Настройки',
      /Смена .+ · Владелец$/,
    ]);

    await sheet.getByRole('link', { name: 'Приход' }).click();
    await expect(page).toHaveURL(/\/purchases/);
    await expect(sheet).toHaveCount(0);
    // Открытый раздел спрятан под «Ещё» — подсвечена она.
    await expect(page.locator('nav').last().getByRole('button', { name: 'Ещё' })).toHaveClass(
      /text-brand-text/,
    );
  });

  test('«Смена» из «Ещё» открывает смену', async ({ page }, testInfo) => {
    onlyOnPhone(testInfo.project.name);
    await page.goto('/sales');

    await page.locator('nav').last().getByRole('button', { name: 'Ещё' }).click();
    await page.getByRole('dialog', { name: 'Ещё' }).getByRole('link', { name: /^Смена/ }).click();

    await expect(page).toHaveURL(/\/shift$/);
    await expect(page.getByRole('heading', { name: 'Смена', exact: true })).toBeVisible();
    await expect(page.locator('nav').last().getByRole('button', { name: 'Ещё' })).toHaveClass(
      /text-brand-text/,
    );
  });
});

test.describe('Нижняя панель кассира', () => {
  test.use({ storageState: CASHIER_STATE });

  test('под «Ещё» — Нет в наличии, Долги, Приход, Расход и Смена', async ({ page }, testInfo) => {
    onlyOnPhone(testInfo.project.name);
    await page.goto('/products');

    await expect(bottomTabs(page)).toHaveText([
      /Товары$/,
      /Продажи$/,
      /Касса$/,
      /Заказы$/,
      /Ещё$/,
    ]);

    await page.locator('nav').last().getByRole('button', { name: 'Ещё' }).click();
    const sheet = page.getByRole('dialog', { name: 'Ещё' });
    await expect(sheet.getByRole('link')).toHaveText([
      /^Нет в наличии\d*$/,
      'Долги',
      'Приход',
      'Расход',
      /Смена .+ · Кассир$/,
    ]);

    // Приход кассир вносит сам — раздел открывается, а не уводит на кассу.
    await sheet.getByRole('link', { name: 'Приход' }).click();
    await expect(page).toHaveURL(/\/purchases/);
    await expect(page.getByRole('heading', { name: 'Приход товара' })).toBeVisible();

    await page.locator('nav').last().getByRole('button', { name: 'Ещё' }).click();
    await page.getByRole('dialog', { name: 'Ещё' }).getByRole('link', { name: 'Расход' }).click();
    await expect(page).toHaveURL(/\/expenses/);
    await expect(page.getByRole('heading', { name: 'Расходы', exact: true })).toBeVisible();

    await page.locator('nav').last().getByRole('button', { name: 'Ещё' }).click();
    await page.getByRole('dialog', { name: 'Ещё' }).getByRole('link', { name: 'Долги' }).click();
    await expect(page).toHaveURL(/\/debts/);
  });

  test('кружок с именем на кассе ведёт в смену', async ({ page }, testInfo) => {
    onlyOnPhone(testInfo.project.name);
    await ensureShiftOpen(page);
    await page.goto('/');

    await page.getByRole('link', { name: /^Смена: / }).click();
    await expect(page).toHaveURL(/\/shift$/);
    await expect(page.getByRole('heading', { name: 'Смена', exact: true })).toBeVisible();
  });
});

test.describe('Компьютер у кассира', () => {
  test.use({ storageState: CASHIER_STATE });

  test('в боковом меню есть «Приход»', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Боковая панель есть только на компьютере');
    await page.goto('/products');

    await expect(page.locator('aside nav a')).toHaveText([
      'Касса',
      'Товары',
      /^Нет в наличии\d*$/,
      'Продажи',
      'Долги',
      'Приход',
      'Расход',
      'Заказы с сайта',
    ]);
    await page.locator('aside nav a', { hasText: 'Приход' }).click();
    await expect(page).toHaveURL(/\/purchases/);
    await expect(page.getByRole('heading', { name: 'Приход товара' })).toBeVisible();
  });
});

test.describe('Компьютер', () => {
  test.use({ storageState: OWNER_STATE });

  test('боковое меню прежнее, кружка на кассе нет', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Боковая панель есть только на компьютере');
    await ensureShiftOpen(page);
    await page.goto('/');

    await expect(page.locator('aside nav a')).toHaveText([
      'Касса',
      'Товары',
      /^Нет в наличии\d*$/,
      'Продажи',
      'Долги',
      'Приход',
      'Расход',
      'Отчёты',
      'Заказы с сайта',
      'Настройки',
    ]);
    // Кружок есть в разметке, но на широком экране спрятан.
    const avatar = page.getByRole('link', { name: /^Смена: /, includeHidden: true });
    await expect(avatar).toHaveCount(1);
    await expect(avatar).toBeHidden();
  });
});
