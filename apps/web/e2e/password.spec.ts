import { expect, test } from '@playwright/test';
import { OWNER_STATE } from './helpers';

/**
 * Смена пароля сотрудника.
 *
 * Сценарий не косметический: учётная запись, созданная при развёртывании,
 * получает пароль из переменной окружения, и он остаётся лежать в настройках
 * хостинга, пока его не сменили. Без этой возможности совет «смените пароль»
 * невыполним.
 */
test.use({ storageState: OWNER_STATE });

test.describe('Пароль сотрудника', () => {
  test('слабый пароль отклоняется, надёжный принимается', async ({ page, request }) => {
    await page.goto('/settings/employees');

    // Работаем с отдельным сотрудником, чтобы не сломать сессию владельца.
    const login = `test${Date.now().toString().slice(-8)}`;
    const firstPassword = 'pervoe-nadezhnoe-slovo';
    const secondPassword = 'vtoroe-nadezhnoe-slovo';

    await page.getByRole('button', { name: 'Добавить', exact: true }).click();

    const createDialog = page.getByRole('dialog');
    await createDialog.getByLabel('Имя и фамилия').fill('Проверка пароля');
    await createDialog.getByLabel('Логин').fill(login);
    await createDialog.getByLabel('Пароль').fill(firstPassword);
    await createDialog.getByRole('button', { name: 'Сохранить' }).click();
    await expect(createDialog).toBeHidden({ timeout: 15_000 });

    const row = page.locator('li').filter({ hasText: login });
    await expect(row).toBeVisible();

    await row.getByRole('button', { name: /^Сменить пароль/ }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Сменить пароль' })).toBeVisible();

    const newPassword = dialog.getByLabel('Новый пароль');
    const repeat = dialog.getByLabel('Повторите пароль');
    const save = dialog.getByRole('button', { name: 'Сохранить' });

    // Короткий пароль не принимается.
    await newPassword.fill('korotk');
    await expect(dialog.getByText('Не короче 8 символов')).toBeVisible();
    await expect(save).toBeDisabled();

    // Пароль из логина угадывается с первой попытки.
    await newPassword.fill(`${login}2026`);
    await expect(dialog.getByText('Слишком простой пароль')).toBeVisible();
    await expect(save).toBeDisabled();

    // Расхождение с повтором тоже не пропускается.
    await newPassword.fill(secondPassword);
    await repeat.fill('drugoe-slovo-sovsem');
    await expect(dialog.getByText('Пароли не совпадают')).toBeVisible();
    await expect(save).toBeDisabled();

    await repeat.fill(secondPassword);
    await expect(save).toBeEnabled();
    await save.click();

    await expect(page.getByText('Пароль изменён')).toBeVisible({ timeout: 15_000 });

    // Новый пароль работает, старый — нет.
    const withNew = await request.post('http://localhost:3010/api/auth/login', {
      data: { login, password: secondPassword },
    });
    expect(withNew.status(), 'вход новым паролем').toBe(200);

    const withOld = await request.post('http://localhost:3010/api/auth/login', {
      data: { login, password: firstPassword },
    });
    expect(withOld.status(), 'старый пароль больше не подходит').toBe(401);
  });
});
