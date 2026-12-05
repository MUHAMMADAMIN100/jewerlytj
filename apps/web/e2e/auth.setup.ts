import { expect, test as setup, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, login, OWNER_STATE, CASHIER_STATE } from './helpers';

/**
 * Разовый вход перед прогоном и приведение состояния к известному.
 *
 * Логин в каждом тесте упирался в защиту от перебора паролей: десять попыток
 * в минуту — это про живого кассира, а не про два десятка тестов подряд.
 * Сессия сохраняется в файл и переиспользуется, что заодно убирает из каждого
 * теста три лишние секунды на форму входа.
 */

const API = 'http://localhost:3010/api';

/**
 * Закрывает смену, оставшуюся от прошлого прогона.
 *
 * База между запусками не сбрасывается, и открытая смена ломала первый же
 * сценарий, который ожидает кассу в исходном состоянии.
 */
async function closeLeftoverShift(request: APIRequestContext, accessToken: string) {
  const current = await request.get(`${API}/shifts/current`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  const shift = current.status() === 200 ? await current.json().catch(() => null) : null;
  if (!shift) return;

  await request.post(`${API}/shifts/close`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: { countedCash: shift.expectedCash ?? 0, note: 'Закрыта перед прогоном тестов' },
  });
}

async function prepare(
  page: Page,
  account: { login: string; password: string },
  statePath: string,
) {
  await login(page, account);

  const accessToken = await page.evaluate(() => localStorage.getItem('chrono.accessToken'));
  expect(accessToken, 'токен должен сохраниться после входа').toBeTruthy();

  await closeLeftoverShift(page.request, accessToken!);
  await page.context().storageState({ path: statePath });
}

setup('вход владельца', async ({ page }) => {
  await prepare(page, ACCOUNTS.owner, OWNER_STATE);
});

setup('вход кассира', async ({ page }) => {
  await prepare(page, ACCOUNTS.cashier, CASHIER_STATE);
});
