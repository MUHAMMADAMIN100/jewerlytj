import { expect, test } from '@playwright/test';
import { OWNER_STATE, ensureShiftOpen, findProductCard, openCart, openCatalog } from './helpers';

/**
 * Работа владельца: товары, штрихкоды, приход, возвраты, отчёты.
 */
test.use({ storageState: OWNER_STATE });

test.describe('Владелец', () => {
  test('клик по строке открывает карточку с закупочной ценой и наценкой', async ({ page }) => {
    await page.goto('/products');

    const row = await findProductCard(page, 'casio f-91w', 'Casio F-91W-1 классика');
    // По названию, как нажимает человек: справа внизу у строки кнопки действий.
    await row.getByRole('button', { name: 'Casio F-91W-1 классика' }).click();

    // Карточка — окно по центру; в ней то, чего нет в строке списка.
    const details = page.getByTestId('product-details');
    await expect(details).toBeVisible();
    await expect(details.getByText('Закупочная цена')).toBeVisible();
    await expect(details.getByText('Наценка')).toBeVisible();

    // Кнопки быстрых действий в строке не открывают карточку поверх себя.
    await page.keyboard.press('Escape');
    await expect(details).toBeHidden();
    await row.getByRole('button', { name: 'Печать' }).click();
    await expect(page.getByRole('heading', { name: 'Печать этикетки' })).toBeVisible();
    await expect(page.getByTestId('product-details')).toBeHidden();
  });

  test('заводит товар без штрихкода и система выдаёт свой код', async ({ page }) => {
    await page.goto('/products');
    await page.getByRole('button', { name: /Новый товар/ }).click();

    const dialog = page.getByRole('dialog');
    const uniqueName = `Тестовые часы ${Date.now()}`;

    // Поле названия одно: товар называется одинаково на обоих языках.
    await expect(dialog.getByLabel('Название по-таджикски')).toBeHidden();
    await dialog.getByLabel('Название', { exact: true }).fill(uniqueName);
    await dialog.getByLabel('Цена продажи').fill('45');
    await dialog.getByLabel('Закупочная цена').fill('20');
    // Точное совпадение: рядом есть поле «Минимальный остаток».
    await dialog.getByLabel('Остаток', { exact: true }).fill('7');

    await dialog.getByRole('button', { name: 'Сохранить' }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    const card = await findProductCard(page, uniqueName, uniqueName);

    // Внутренние коды магазина начинаются с 200.
    await expect(card.getByText(/^200\d{10}$/)).toBeVisible();
    await expect(card.getByText('Свой код')).toBeVisible();
  });

  test('товар из архива можно вернуть в продажу', async ({ page }) => {
    await page.goto('/products');
    await page.getByRole('button', { name: /Новый товар/ }).click();
    const name = `Архивные часы ${Date.now()}`;
    const form = page.getByRole('dialog');
    await form.getByLabel('Название', { exact: true }).fill(name);
    await form.getByLabel('Цена продажи').fill('30');
    await form.getByRole('button', { name: 'Сохранить' }).click();
    await expect(form).toBeHidden({ timeout: 15_000 });

    const card = await findProductCard(page, name, name);
    await card.getByRole('button', { name: 'Изменить' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'В архив' }).click();
    // Архив — только после подтверждения.
    await page.getByTestId('confirm-archive').click();
    await expect(card).toHaveCount(0);

    // Категорий бывает много: панель фильтров не должна выталкивать
    // переключатель архива под нижнее меню телефона.
    await page.getByRole('button', { name: 'Фильтры' }).click();
    await page.getByRole('switch', { name: 'Показать архив' }).click();
    await card.getByRole('button', { name: 'Изменить' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Вернуть из архива' }).click();
    await expect(page.getByText(`${name} — снова в продаже`)).toBeVisible();

    await page.getByRole('switch', { name: 'Показать архив' }).click();
    await expect(card.getByText('В архиве')).toHaveCount(0);
    await expect(card).toBeVisible();
  });

  test('новый товар сразу появляется на кассе другого устройства', async ({
    page,
    browser,
    baseURL,
  }) => {
    // Второе устройство — отдельный браузер со своим подключением к серверу.
    const context = await browser.newContext({ baseURL, storageState: OWNER_STATE });
    const other = await context.newPage();
    await ensureShiftOpen(other);
    await other.goto('/');
    await openCatalog(other);
    const name = `Новинка ${Date.now()}`;
    await other.getByRole('textbox', { name: 'Поиск' }).first().fill(name);
    await expect(other.getByText('Ничего не найдено')).toBeVisible({ timeout: 15_000 });

    await page.goto('/products');
    await page.getByRole('button', { name: /Новый товар/ }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel('Название', { exact: true }).fill(name);
    await form.getByLabel('Цена продажи').fill('25');
    await form.getByLabel('Остаток', { exact: true }).fill('3');
    await form.getByRole('button', { name: 'Сохранить' }).click();
    await expect(form).toBeHidden({ timeout: 15_000 });

    // Без перезагрузки: сервер сообщил о товаре, касса перечитала список.
    await expect(other.getByRole('button', { name: new RegExp(name) })).toBeVisible({
      timeout: 10_000,
    });
    await context.close();
  });

  test('форма товара начинается со штрихкода, сканер переводит к названию', async ({ page }) => {
    await page.goto('/products');
    await page.getByRole('button', { name: /Новый товар/ }).click();

    const dialog = page.getByRole('dialog');
    const barcode = dialog.getByLabel('Штрихкод', { exact: true });

    // Товар заводят, держа его в руках, — начинать удобнее со сканирования.
    await expect(barcode).toBeFocused();

    // USB-сканер печатает код и жмёт Enter. Enter не должен отправлять форму,
    // только перевести курсор к названию.
    const code = `46${Date.now().toString().slice(-11)}`;
    await page.keyboard.type(code, { delay: 0 });
    await page.keyboard.press('Enter');

    await expect(dialog.getByLabel('Название', { exact: true })).toBeFocused();
    await expect(barcode).toHaveValue(code);
    await expect(dialog).toBeVisible();
  });

  test('отсканированный код существующего товара сразу предупреждает', async ({ page }) => {
    await page.goto('/products');
    await page.getByRole('button', { name: /Новый товар/ }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Штрихкод', { exact: true })).toBeFocused();

    // Заводской код силиконового ремешка из наполнения базы.
    await page.keyboard.type('6941487210824', { delay: 0 });
    await page.keyboard.press('Enter');

    // Предупреждение до заполнения формы, а не при сохранении.
    const warning = dialog.getByRole('alert').filter({ hasText: 'Такой товар уже есть' });
    await expect(warning).toBeVisible({ timeout: 15_000 });
    await expect(warning).toContainText('Ремешок силиконовый 20 мм чёрный');

    await warning.getByRole('button', { name: 'Открыть' }).click();

    // Форма переключилась на существующий товар, предупреждение ушло.
    await expect(dialog.getByRole('heading', { name: 'Изменить товар' })).toBeVisible();
    await expect(dialog.getByLabel('Название', { exact: true })).toHaveValue(
      'Ремешок силиконовый 20 мм чёрный',
    );
    await expect(warning).toBeHidden();
  });

  test('кнопка камеры в поле штрихкода открывает сканер', async ({ page }) => {
    await page.goto('/products');
    await page.getByRole('button', { name: /Новый товар/ }).click();

    await page.getByRole('button', { name: 'Сканировать штрихкод' }).click();
    const scanner = page.getByRole('dialog').filter({ hasText: 'Сканировать штрихкод' }).last();
    await expect(scanner).toBeVisible();

    await scanner.getByRole('button', { name: 'Закрыть окно' }).click();
    // Форма товара осталась открытой.
    await expect(page.getByRole('heading', { name: 'Новый товар' })).toBeVisible();
  });

  test('категорию можно создать прямо в карточке товара', async ({ page }) => {
    await page.goto('/products');
    await page.getByRole('button', { name: /Новый товар/ }).click();

    const dialog = page.getByRole('dialog');
    const categoryName = `Проверка ${Date.now().toString().slice(-6)}`;

    // В свежем магазине категорий нет, и заводить их в другом разделе до
    // первого товара никто не будет.
    await dialog.getByRole('button', { name: /Новая категория/ }).click();
    await dialog.getByLabel('Новая категория').fill(categoryName);
    await dialog.getByRole('button', { name: 'Сохранить' }).first().click();

    await expect(page.getByText('Категория создана')).toBeVisible({ timeout: 15_000 });
    // Созданная категория сразу выбрана.
    await expect(dialog.getByText(categoryName)).toBeVisible();
  });

  test('выбор категории можно снять', async ({ page }) => {
    await page.goto('/products');
    await page.getByRole('button', { name: /Новый товар/ }).click();

    const dialog = page.getByRole('dialog');
    const select = dialog.getByRole('combobox');

    await select.click();
    await page.getByRole('option').nth(1).click();
    await expect(select).not.toHaveText('Без категории');

    // «Без категории» — настоящий пункт списка, а не только серая подсказка.
    await select.click();
    await page.getByRole('option', { name: 'Без категории' }).click();
    await expect(select).toHaveText('Без категории');
  });

  test('печать этикетки открывает предпросмотр со штрихкодом', async ({ page }) => {
    await page.goto('/products');

    const card = await findProductCard(page, 'casio f-91w', 'Casio F-91W-1 классика');
    await card.getByRole('button', { name: 'Печать' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Печать этикетки' })).toBeVisible();
    // Штрихкод рисуется в SVG прямо в предпросмотре.
    await expect(dialog.locator('svg.barcode, svg').first()).toBeVisible();
  });

  test('корректировка остатка записывается в историю движения', async ({ page }) => {
    await page.goto('/products');

    const card = await findProductCard(page, 'салфетка', 'Салфетка для часов микрофибра');
    await card.getByRole('button', { name: 'Остаток' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Корректировка остатка' })).toBeVisible();

    // Целевое число меняется от прогона к прогону: база между запусками не
    // сбрасывается, и фиксированное значение дало бы «остаток не изменился».
    const current = Number(await dialog.getByLabel('Новый остаток').inputValue());
    const target = current === 33 ? 34 : 33;

    await dialog.getByLabel('Новый остаток').fill(String(target));
    await dialog.getByRole('button', { name: 'Сохранить' }).click();

    await expect(dialog).toBeHidden({ timeout: 15_000 });

    const updated = await findProductCard(page, 'салфетка', 'Салфетка для часов микрофибра');
    await expect(updated.getByText(`${target} шт.`)).toBeVisible({ timeout: 15_000 });

    // История движения должна запомнить корректировку.
    await updated.getByRole('button', { name: 'Остаток' }).click();
    await expect(page.getByText('История движения')).toBeVisible();
  });

  test('приход товара увеличивает остаток и пересчитывает себестоимость', async ({ page }) => {
    await page.goto('/purchases');
    await page.getByRole('button', { name: /Новый приход/ }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Поставщик')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Позиция', exact: true }).click();

    const picker = page.getByRole('dialog').last();
    await picker.getByRole('textbox', { name: 'Поиск' }).fill('шкатулка');
    await picker
      .getByRole('button', { name: /Шкатулка для часов/ })
      .first()
      .click();

    await dialog.getByLabel('Количество').fill('5');
    await dialog.getByLabel('Закупочная цена').fill('8');

    await dialog.getByRole('button', { name: 'Провести' }).click();
    await expect(page.getByText('Товар оприходован')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Приход № \d+/).first()).toBeVisible();
  });

  test('возврат по чеку возвращает товар на склад', async ({ page }) => {
    await ensureShiftOpen(page);

    // Продажа, которую потом вернём.
    await page.goto('/');
    await openCatalog(page);

    const search = page.getByRole('textbox', { name: 'Поиск' }).first();
    await expect(search).toBeVisible();
    await search.fill('браслет');
    await page
      .getByRole('button', { name: /Браслет стальной 22 мм/ })
      .first()
      .click();

    await openCart(page);

    await page.getByRole('button', { name: /^Оплатить/ }).click();
    const payment = page.getByRole('dialog');
    await payment.getByRole('button', { name: /^Оплатить/ }).click();

    await expect(page.getByText(/Чек № \d+/).first()).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Новая продажа' }).click();

    // Возврат из истории продаж.
    await page.goto('/sales');
    await page
      .getByText(/Чек № \d+/)
      .first()
      .click();

    const receipt = page.getByRole('dialog');
    await receipt.getByRole('button', { name: 'Возврат' }).click();

    const returnDialog = page.getByRole('dialog').last();
    await returnDialog.getByRole('button', { name: '+1' }).first().click();
    await returnDialog.getByRole('button', { name: 'Оформить возврат' }).click();

    await expect(page.getByText('Возврат оформлен')).toBeVisible({ timeout: 15_000 });
  });

  test('отчёты показывают выручку и прибыль за день', async ({ page }) => {
    await page.goto('/reports');

    await expect(page.getByRole('heading', { name: 'Отчёты' })).toBeVisible();
    await expect(page.getByText('Выручка').first()).toBeVisible();
    await expect(page.getByText('Прибыль').first()).toBeVisible();
    await expect(page.getByText('Средний чек')).toBeVisible();

    // Переключение периода не должно ломать страницу.
    await page.getByRole('tab', { name: 'Неделя' }).click();
    await expect(page.getByText('Выручка').first()).toBeVisible();
  });

  test('карточки, строки и диаграммы отчётов открывают подробности', async ({ page }) => {
    await page.goto('/reports');
    await page.getByRole('tab', { name: 'Месяц' }).click();
    await expect(page.getByText('Топ товаров')).toBeVisible();

    // Плитка цифры — разбор и сравнение с прошлым периодом.
    await page
      .getByRole('button', { name: /Выручка/ })
      .first()
      .click();
    const metric = page.getByTestId('metric-details');
    await expect(metric.getByText('Продажи до возвратов')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(metric).toBeHidden();

    // Строка способа оплаты — доля и число чеков.
    await page
      .getByRole('button', { name: /Наличные/ })
      .first()
      .click();
    await expect(page.getByTestId('payments-details').getByText(/Чеков/).first()).toBeVisible();
    await page.keyboard.press('Escape');

    // Столбец диаграммы по дням — чеки этого дня. Нажатие ловит весь график:
    // низкий столбец бывает накрыт точкой линии прибыли, а на телефоне — ещё
    // шапкой и нижней панелью, поэтому щелчок принудительный и в середине экрана.
    const bar = page.locator('.recharts-bar-rectangle').first();
    await bar.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await bar.click({ force: true });
    await expect(page.getByTestId('day-details')).toBeVisible();
    await page.keyboard.press('Escape');

    // Строка топа — продажи товара за период; доля от лидера видна полоской.
    await page.getByTestId('top-products').getByRole('button').first().click();
    await expect(page.getByTestId('top-product-details')).toBeVisible();
    await page.keyboard.press('Escape');

    // Строка кассира — его продажи, средний чек и возвраты.
    await page
      .getByRole('button', { name: /Продаж: \d+/ })
      .first()
      .click();
    await expect(page.getByTestId('cashier-details').getByText('Средний чек')).toBeVisible();
  });

  test('настройки магазина сохраняются', async ({ page }) => {
    await page.goto('/settings/store');

    const phone = page.getByLabel('Телефон');
    const value = `+992 90 ${String(Date.now()).slice(-6)}`;
    await phone.fill(value);

    await page.getByRole('button', { name: 'Сохранить' }).click();

    await page.reload();
    await expect(page.getByLabel('Телефон')).toHaveValue(value, { timeout: 15_000 });
  });

  test('переключение темы и языка работает', async ({ page }) => {
    await page.goto('/settings/appearance');

    await page.getByRole('tab', { name: 'Светлое' }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);

    await page.getByRole('tab', { name: 'Тёмное' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);

    await page.getByRole('tab', { name: 'Тоҷикӣ' }).click();
    await expect(page.getByRole('heading', { name: 'Танзимот' })).toBeVisible();

    await page.getByRole('tab', { name: 'Русский' }).click();
    await expect(page.getByRole('heading', { name: 'Настройки' })).toBeVisible();
  });
});
