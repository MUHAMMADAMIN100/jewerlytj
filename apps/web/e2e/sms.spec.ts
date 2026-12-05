import { expect, test } from '@playwright/test';
import type { SmsStatusDto } from '@chrono/shared';
import {
  OWNER_STATE,
  addProductBySearch,
  ensureShiftOpen,
  ensureStock,
  openCart,
  ownerApi,
} from './helpers';
// Тестовая замена payom из сервера: принимает смс, никуда их не отправляя.
import { MOCK_SENDER, startPayomMock } from '../../api/scripts/payom-mock.mjs';

/**
 * Смс-чек через payom.tj — на тестовой замене payom.
 *
 * Сервер для этих проверок запускается с PAYOM_TOKEN=test-payom-token,
 * PAYOM_BASE_URL=http://127.0.0.1:3099 и SMS_POLL_MS=1000. Без них проверки
 * пропускаются: настоящие смс из тестов не отправляются.
 */

const PRODUCT = { query: 'casio f-91w', name: 'Casio F-91W-1 классика' };
const MOCK_URL = 'http://127.0.0.1:3099';

interface SentSms {
  telephone: string;
  text: string;
  senderName: string;
}

async function sent(): Promise<SentSms[]> {
  return (await fetch(`${MOCK_URL}/__sent`)).json() as Promise<SentSms[]>;
}

test.describe('Смс-чек', () => {
  test.use({ storageState: OWNER_STATE });

  test.beforeAll(async () => {
    const status = await ownerApi<SmsStatusDto>('/sms/status');
    test.skip(!status.configured, 'Сервер запущен без PAYOM_TOKEN — смс не проверяются');
    // Замена payom живёт до конца прогона: вторая группа проверок её же и
    // найдёт, если порт уже занят.
    await startPayomMock(3099).catch(() => null);
    await ownerApi('/sms/settings', {
      method: 'PUT',
      body: { enabled: true, senderName: MOCK_SENDER },
    });
  });

  test.afterAll(async () => {
    await ownerApi('/sms/settings', { method: 'PUT', body: { enabled: true, senderName: null } });
  });

  test('настройки: payom подключён, баланс, пробная смс и журнал', async ({ page }) => {
    await page.goto('/settings/sms');
    const card = page.getByTestId('sms-settings');
    await expect(card.getByTestId('sms-connection')).toContainText('payom.tj подключён');
    await expect(card.getByTestId('sms-balance')).toContainText('100.50');
    await expect(card.getByTestId('sms-ready')).toContainText('Смс-чеки работают');

    // Имя отправителя вписывается руками: payom не отдаёт список имён токену.
    const sender = card.getByRole('textbox', { name: 'Имя отправителя' });
    await expect(sender).toHaveValue(MOCK_SENDER);
    await expect(card.getByTestId('sms-sender-save')).toBeDisabled();
    await sender.fill('Chrono.tj');
    await card.getByTestId('sms-sender-save').click();
    await expect(page.getByText('Сохранено')).toBeVisible();
    // Имя ещё не одобрено в payom: пробная смс не уходит, и видно почему.
    await card.getByRole('textbox', { name: 'Телефон покупателя' }).fill('90 700 11 21');
    await card.getByTestId('sms-test-send').click();
    await expect(page.getByText(/не одобрено/).first()).toBeVisible();
    await sender.fill(MOCK_SENDER);
    await card.getByTestId('sms-sender-save').click();
    await expect(sender).toHaveValue(MOCK_SENDER);
    await expect(card.getByTestId('sms-sender-save')).toBeDisabled();

    await card.getByRole('textbox', { name: 'Телефон покупателя' }).fill('90 700 11 22');
    await card.getByTestId('sms-test-send').click();
    await expect(page.getByText('Пробная смс отправлена')).toBeVisible();
    await expect(card.getByTestId('sms-journal')).toContainText('проверка смс-чеков');
    expect((await sent()).some((sms) => sms.telephone === '+992907001122')).toBe(true);
  });

  test('касса: смс-чек по-таджикски после оплаты, статус «доставлен»', async ({ page }) => {
    await ensureStock(PRODUCT.name);
    await ensureShiftOpen(page);
    await addProductBySearch(page, PRODUCT.query, PRODUCT.name);
    await openCart(page);
    await page.getByRole('button', { name: /^Оплатить/ }).click();

    const dialog = page.getByRole('dialog', { name: 'Оплата' });
    const sms = dialog.getByTestId('sms-receipt');
    await sms.getByRole('button', { name: /Смс-чек/ }).click();
    const phone = sms.getByLabel('Телефон покупателя');

    // Неверный номер — оплату не пропустит, пока его не исправят.
    await phone.fill('12345');
    await expect(sms.getByText('Номер для смс: +992 и 9 цифр')).toBeVisible();
    await expect(dialog.getByRole('button', { name: /^Оплатить/ })).toBeDisabled();

    await phone.fill('93 400 50 60');
    await sms.getByRole('tab', { name: 'TJ' }).click();
    await dialog.getByRole('button', { name: /^Оплатить/ }).click();

    const status = page.getByTestId('sms-status');
    await expect(status).toBeVisible({ timeout: 15_000 });
    await expect(status).toHaveAttribute('data-status', 'DELIVERED', { timeout: 15_000 });
    await expect(status).toContainText('+992 93 400 50 60');

    const number = (
      await page
        .getByText(/^Чек № \d+$/)
        .first()
        .innerText()
    ).replace(/\D/g, '');
    const message = (await sent()).find((sms) => sms.text.includes(`№${number} `));
    expect(message?.telephone).toBe('+992934005060');
    expect(message?.text).toMatch(
      /^Мағозаи .+: чеки №\d+ ба маблағи .+ с\. Ташаккур барои харид!$/,
    );
  });

  test('без имени отправителя поля смс в окне оплаты нет', async ({ page }) => {
    await ownerApi('/sms/settings', { method: 'PUT', body: { enabled: true, senderName: null } });
    await ensureStock(PRODUCT.name);
    await ensureShiftOpen(page);
    await addProductBySearch(page, PRODUCT.query, PRODUCT.name);
    await openCart(page);
    await page.getByRole('button', { name: /^Оплатить/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Оплата' });
    await expect(dialog.getByRole('button', { name: /^Оплатить/ })).toBeVisible();
    await expect(dialog.getByTestId('sms-receipt')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Очистить' }).click();
    await ownerApi('/sms/settings', {
      method: 'PUT',
      body: { enabled: true, senderName: MOCK_SENDER },
    });
  });
});
