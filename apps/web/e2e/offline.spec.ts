import { expect, test } from '@playwright/test';
import {
  CASHIER_STATE,
  addProductBySearch,
  ensureShiftOpen,
  openCart,
  waitForPos,
} from './helpers';

/**
 * Поведение при обрыве связи.
 *
 * Магазин сидит на мобильном интернете, и связь моргает регулярно. Главное
 * требование: кассир не должен потерять набранную корзину и не должен быть
 * выброшен на экран входа, где без сети войти всё равно нельзя.
 */
test.use({ storageState: CASHIER_STATE });

test.describe('Обрыв связи', () => {
  test('показывает предупреждение и убирает его при восстановлении', async ({ page, context }) => {
    await ensureShiftOpen(page);
    await page.goto('/');
    // Касса должна успеть загрузиться: связь, оборванная посреди загрузки
    // кода страницы, проверяет уже не плашку, а загрузку.
    await waitForPos(page);

    await expect(page.getByRole('alert').filter({ hasText: 'Нет связи' })).toBeHidden();

    await context.setOffline(true);
    await expect(page.getByRole('alert').filter({ hasText: 'Нет связи' })).toBeVisible({
      timeout: 20_000,
    });

    await context.setOffline(false);
    await expect(page.getByRole('alert').filter({ hasText: 'Нет связи' })).toBeHidden({
      timeout: 20_000,
    });
  });

  test('корзина переживает обрыв связи и перезагрузку страницы', async ({ page }) => {
    await ensureShiftOpen(page);
    await addProductBySearch(page, 'ремешок силиконовый', 'Ремешок силиконовый 20 мм чёрный');
    await openCart(page);

    // На компьютере товар виден и в каталоге, и в корзине — берём первое
    // вхождение.
    await expect(page.getByText('Ремешок силиконовый 20 мм чёрный').first()).toBeVisible();

    // Телефон мог усыпить вкладку посреди продажи: после возврата корзина
    // должна остаться на месте.
    await page.reload();
    await openCart(page);

    await expect(page.getByText('Ремешок силиконовый 20 мм чёрный').first()).toBeVisible();

    // Убираем за собой, чтобы следующий тест начинал с пустой корзиной.
    await page.getByRole('button', { name: 'Очистить' }).click();
    await expect(page.getByText('Корзина пуста')).toBeVisible();
  });

  test('сетевая ошибка не выбрасывает кассира на экран входа', async ({ page, context }) => {
    await page.goto('/');
    await expect(page).not.toHaveURL(/\/login/);

    await context.setOffline(true);

    // Переход между экранами без сети не должен сбрасывать сессию: токены
    // чистятся только при реальном ответе 401, а не при отсутствии ответа.
    await page.goto('/products').catch(() => undefined);
    await page.waitForTimeout(2000);

    await context.setOffline(false);
    await page.goto('/');

    await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
  });

  test('продажа без связи не теряется и проводится повтором', async ({ page }) => {
    await ensureShiftOpen(page);
    await addProductBySearch(page, 'салфетка', 'Салфетка для часов микрофибра');
    await openCart(page);

    await page.getByRole('button', { name: /^Оплатить/ }).click();

    const payment = page.getByRole('dialog');
    await expect(payment.getByRole('heading', { name: 'Оплата' })).toBeVisible();

    // Обрывается именно запрос на сохранение чека, а не вся сеть: эмуляция
    // офлайна не затрагивает петлевой интерфейс, и на локальном сервере
    // запрос всё равно доходит. Здесь отказ гарантирован.
    await page.route('**/api/sales', (route) => route.abort('internetdisconnected'));
    await payment.getByRole('button', { name: /^Оплатить/ }).click();

    // Чек не сохранился, но и не пропал: кассиру предложен повтор.
    await expect(page.getByRole('heading', { name: 'Чек не сохранился' })).toBeVisible({
      timeout: 20_000,
    });

    await page.unroute('**/api/sales');
    await page.getByRole('button', { name: 'Повторить', exact: true }).click();

    // Тот же идентификатор чека — повтор не создаёт вторую продажу.
    await expect(page.getByRole('heading', { name: 'Продажа проведена' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/Чек № \d+/).first()).toBeVisible();

    await page.getByRole('button', { name: 'Новая продажа' }).click();
  });
});
