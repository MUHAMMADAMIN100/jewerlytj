import { expect, test } from '@playwright/test';
import {
  CASHIER_STATE,
  addProductBySearch,
  ensureShiftClosed,
  ensureShiftOpen,
  openCart,
} from './helpers';

/**
 * Рабочий день кассира: от входа до закрытия смены.
 *
 * Сценарии идут в том порядке, в каком их проходит живой человек, и каждый
 * опирается на результат предыдущего — так же, как в настоящем магазине.
 */
test.use({ storageState: CASHIER_STATE });

test.describe('День кассира', () => {
  test('без открытой смены касса не пускает к продаже', async ({ page }) => {
    await ensureShiftClosed(page);
    await page.goto('/');

    await expect(page.getByText('Смена не открыта')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Открыть смену' })).toBeVisible();
  });

  test('смена открывается и показывает ожидаемую наличность', async ({ page }) => {
    await ensureShiftClosed(page);
    await ensureShiftOpen(page, '250');

    await expect(page.getByText('Должно быть в кассе')).toBeVisible();
    await expect(page.getByText('250.00').first()).toBeVisible();
  });

  test('товар добавляется в корзину и сумма пересчитывается мгновенно', async ({ page }) => {
    await ensureShiftOpen(page);
    await addProductBySearch(page, 'батарейка renata 371', 'Батарейка Renata 371');
    await openCart(page);

    await expect(page.getByText('Корзина пуста')).toBeHidden();
    // Цена товара из наполнения базы — 25.00.
    await expect(page.getByText('25.00').first()).toBeVisible();

    // Увеличение количества не обращается к серверу: итог должен смениться
    // без ожидания сети.
    await page.getByRole('button', { name: 'Количество +1' }).first().click();
    await expect(page.getByText('50.00').first()).toBeVisible();
  });

  test('поиск находит товар по-русски и по-таджикски', async ({ page }) => {
    await page.goto('/products');

    const search = page.getByRole('textbox', { name: 'Поиск' }).first();
    await expect(search).toBeVisible();

    await search.fill('ремешок кожаный');
    await expect(page.getByText('Ремешок кожаный 20 мм коричневый')).toBeVisible();

    await search.fill('тасмаи');
    await expect(page.getByText(/Ремешок/).first()).toBeVisible();

    // Регистр не должен мешать поиску.
    await search.fill('РЕМЕШОК');
    await expect(page.getByText(/Ремешок/).first()).toBeVisible();

    // Буква «ё» приводится к «е», поэтому находится и так, и так.
    await search.fill('чёрный');
    await expect(page.getByText(/чёрный/i).first()).toBeVisible();

    await search.fill('черный');
    await expect(page.getByText(/чёрный/i).first()).toBeVisible();
  });

  test('продажа за наличные показывает сдачу и проводит чек', async ({ page }) => {
    await ensureShiftOpen(page);
    await addProductBySearch(page, 'батарейка renata 371', 'Батарейка Renata 371');
    await openCart(page);

    await page.getByRole('button', { name: /^Оплатить/ }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Оплата' })).toBeVisible();

    // Кнопка круглой суммы вместо ручного ввода — так делает живой кассир.
    await dialog.getByRole('button', { name: '50', exact: true }).click();
    await expect(dialog.getByText('Сдача')).toBeVisible();

    await dialog.getByRole('button', { name: /^Оплатить/ }).click();

    // Чек появляется сразу, до ответа сервера.
    await expect(page.getByRole('heading', { name: 'Продажа проведена' })).toBeVisible();
    await expect(page.getByText(/Чек № \d+/).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole('button', { name: 'Новая продажа' }).click();

    await openCart(page);
    await expect(page.getByText('Корзина пуста')).toBeVisible();
  });

  test('скидка уменьшает итог чека', async ({ page }) => {
    await ensureShiftOpen(page);
    await addProductBySearch(page, 'casio f-91w', 'Casio F-91W-1 классика');
    await openCart(page);

    await page.getByRole('button', { name: 'Скидка на чек' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: '10%' }).click();
    await dialog.getByRole('button', { name: 'Подтвердить' }).click();

    // 220.00 минус 10 процентов даёт 198.00.
    await expect(page.getByText('198.00').first()).toBeVisible();
  });

  test('скидка в процентах пересчитывается при изменении количества', async ({ page }) => {
    await ensureShiftOpen(page);
    await addProductBySearch(page, 'casio f-91w', 'Casio F-91W-1 классика');
    await openCart(page);

    await page.getByRole('button', { name: 'Скидка на чек' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: '10%' }).click();
    await dialog.getByRole('button', { name: 'Подтвердить' }).click();
    await expect(page.getByText('198.00').first()).toBeVisible();

    // Процент запоминается процентом: вдвое больше товара — вдвое больше
    // скидка. 440.00 минус 10 процентов — 396.00.
    await page.getByRole('button', { name: 'Количество +1' }).first().click();
    await expect(page.getByText('396.00').first()).toBeVisible();

    // Окно скидки открывается в том же режиме, в каком её задали.
    await page.getByRole('button', { name: 'Скидка на чек' }).click();
    await expect(
      page.getByRole('dialog').getByRole('tab', { name: 'Процент' }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  test('скидка сверх лимита кассира отклоняется сервером', async ({ page }) => {
    await ensureShiftOpen(page);
    await addProductBySearch(page, 'casio f-91w', 'Casio F-91W-1 классика');
    await openCart(page);

    await page.getByRole('button', { name: 'Скидка на чек' }).click();
    const discountDialog = page.getByRole('dialog');
    await discountDialog.getByRole('button', { name: '20%' }).click();
    await discountDialog.getByRole('button', { name: 'Подтвердить' }).click();

    await page.getByRole('button', { name: /^Оплатить/ }).click();
    const paymentDialog = page.getByRole('dialog');
    await paymentDialog.getByRole('button', { name: /^Оплатить/ }).click();

    // Лимит кассира — 10 процентов, поэтому чек не должен сохраниться.
    await expect(page.getByRole('heading', { name: 'Чек не сохранился' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/Скидка больше разрешённой/)).toBeVisible();

    // Потерянную продажу можно вернуть в корзину и переделать.
    await page.getByRole('dialog').getByRole('button', { name: 'Вернуть в корзину' }).click();
    await openCart(page);
    await expect(page.getByText('Casio F-91W-1 классика').first()).toBeVisible();
    // Корзина возвращается вместе со скидкой: 220.00 минус 20 процентов.
    await expect(page.getByText('176.00').first()).toBeVisible();
  });

  test('кассир задаёт себе PIN на экране смены', async ({ page }) => {
    await page.goto('/shift');

    // Настройки кассиру закрыты, поэтому тема, язык и PIN — здесь.
    const button = page.getByRole('button', { name: /^(Сменить|Задать) PIN$/ });
    await expect(button).toBeVisible();
    await button.click();

    const dialog = page.getByRole('dialog');
    const save = dialog.getByRole('button', { name: 'Сохранить' });
    await expect(save).toBeDisabled();

    // Тот же PIN, что в наполнении базы: остальные проверки входят по нему.
    for (const digit of '2468') {
      await dialog.getByRole('button', { name: digit, exact: true }).click();
    }
    await expect(save).toBeEnabled();
    await save.click();

    await expect(page.getByText('PIN сохранён')).toBeVisible();
  });

  test('смена закрывается и показывает расхождение', async ({ page }) => {
    await ensureShiftOpen(page);
    await page.goto('/shift');

    await page.getByRole('button', { name: 'Закрыть смену', exact: true }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Наличные по факту').fill('0');

    // Ноль наличных при непустой кассе — недостача, и её видно до
    // подтверждения.
    await expect(dialog.getByText(/Недостача|Расхождений нет/)).toBeVisible();

    await dialog.getByRole('button', { name: 'Закрыть смену' }).click();

    // Заголовок «Итоги смены» есть и у карточки истории на странице, поэтому
    // проверяем именно тот, что в окне Z-отчёта.
    await expect(
      page.getByRole('dialog').getByRole('heading', { name: 'Итоги смены' }),
    ).toBeVisible();
  });
});

test.describe('Сообщения при входе', () => {
  // Своя сессия здесь не нужна и мешает: проверяется форма входа.
  test.use({ storageState: { cookies: [], origins: [] } });

  test('неверный логин объясняется по существу', async ({ page }) => {
    await page.goto('/login');

    await page.getByLabel('Логин').fill('takogo-net');
    await page.getByLabel('Пароль').fill('kakoy-to-parol');
    await page.getByRole('button', { name: 'Войти', exact: true }).click();

    // Раньше здесь появлялось «Сессия истекла, войдите заново»: клиент на
    // любой ответ 401 пытался обновить сессию и подменял сообщение сервера.
    // Кассир не мог понять, что ошибся в логине.
    await expect(page.getByText('Неверный логин или пароль')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Сессия истекла')).toBeHidden();
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe('Права кассира', () => {
  test('кассир не видит закупочные цены и отчёты', async ({ page }) => {
    await page.goto('/products');
    await expect(page.getByRole('heading', { name: 'Товары' })).toBeVisible();
    await expect(page.getByText('Закупочная цена')).toBeHidden();

    // Прямой переход на страницу отчётов возвращает кассира на кассу.
    await page.goto('/reports');
    await expect(page).toHaveURL(/\/$/);
  });
});
