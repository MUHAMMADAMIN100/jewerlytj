/**
 * Снимки долгов: список, окно долга, погашение, оплата «В долг» на кассе,
 * меню «Ещё» на телефоне. Попутно собирает ошибки браузера.
 *
 * Запуск: node scripts/shots-debts.mjs [папка]
 * Нужны запущенные API (порт 3010) и сайт (порт 5195), открытая смена
 * владельца не нужна — окно оплаты открывается у кассира.
 */
import { chromium, devices } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = process.argv[2] ?? 'screenshots/debts';
const BASE = 'http://localhost:5195';
mkdirSync(OUT, { recursive: true });

async function login(login, password) {
  const response = await fetch('http://localhost:3010/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login, password }),
  });
  return response.json();
}

const owner = await login('admin', 'admin12345');
const cashier = await login('kassir', 'kassir12345');

const browser = await chromium.launch();
const errors = [];
let failed = 0;

for (const mobile of [false, true]) {
  for (const theme of ['dark', 'light']) {
    for (const [who, tokens] of [
      ['owner', owner],
      ['cashier', cashier],
    ]) {
      const tag = `${mobile ? 'phone' : 'desktop'}-${theme}-${who}`;
      const context = await browser.newContext({
        ...(mobile ? devices['Pixel 7'] : { viewport: { width: 1440, height: 900 } }),
        locale: 'ru-RU',
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(`${tag}: ${error.message}`));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(`${tag}: ${message.text()}`);
      });
      await page.addInitScript(
        ({ tokens, theme }) => {
          localStorage.setItem('chrono.theme', theme);
          localStorage.setItem('chrono.accessToken', tokens.accessToken);
          localStorage.setItem('chrono.refreshToken', tokens.refreshToken);
          localStorage.setItem('chrono.user', JSON.stringify(tokens.user));
        },
        { tokens, theme },
      );
      const shot = async (name, fullPage = false) => {
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${OUT}/${tag}-${name}.png`, fullPage });
      };
      const step = async (name, run) => {
        try {
          await run();
          console.log(`  ok   ${tag} ${name}`);
        } catch (error) {
          failed += 1;
          console.log(`  FAIL ${tag} ${name}: ${error.message.split('\n')[0]}`);
          await page.screenshot({ path: `${OUT}/${tag}-${name}-FAIL.png` }).catch(() => {});
          await page.keyboard.press('Escape').catch(() => {});
        }
      };

      await step('list', async () => {
        await page.goto(`${BASE}/debts`);
        await page.getByTestId('debt-row').first().waitFor({ timeout: 10_000 });
        await shot('list', true);
      });

      if (who === 'owner') {
        await step('details', async () => {
          await page.getByTestId('debt-row').first().click();
          await page.getByTestId('debt-details').getByText('Что купил').waitFor();
          await shot('details');
        });
        await step('repay', async () => {
          await page.getByRole('button', { name: 'Погасить', exact: true }).click();
          const dialog = page.getByRole('dialog', { name: 'Погашение долга' });
          await dialog.getByRole('tab', { name: 'Безналичный' }).click();
          await shot('repay');
          await page.keyboard.press('Escape');
          await page.keyboard.press('Escape');
        });
        await step('paid-filter', async () => {
          await page.getByRole('tab', { name: 'Погашенные', exact: true }).click();
          await page.waitForTimeout(800);
          await shot('paid');
        });
        if (mobile) {
          await step('more-menu', async () => {
            await page.locator('nav').last().getByRole('button', { name: 'Ещё' }).click();
            await page.getByRole('dialog', { name: 'Ещё' }).waitFor();
            await shot('more');
            await page.keyboard.press('Escape');
          });
        }
      } else {
        await step('pay-debt', async () => {
          await page.goto(BASE);
          const catalogTab = page.getByRole('button', { name: 'Товары', exact: true });
          if (await catalogTab.isVisible().catch(() => false)) await catalogTab.click();
          await page.getByRole('textbox', { name: 'Поиск' }).first().fill('casio f-91w');
          await page.getByRole('button', { name: /Casio F-91W-1 классика/ }).first().click();
          const cartTab = page.getByRole('button', { name: /^Корзина/ });
          if (await cartTab.isVisible().catch(() => false)) await cartTab.click();
          await page.getByRole('button', { name: /^Оплатить/ }).first().click();
          const dialog = page.getByRole('dialog');
          await dialog.getByRole('button', { name: 'В долг', exact: true }).click();
          await dialog.getByLabel('Имя клиента').fill('Фарход Каримов');
          await dialog.getByLabel('Телефон клиента').fill('+992 90 555 12 34');
          await dialog.getByLabel('Оплачено сразу').fill('50');
          await shot('pay-debt');
          await dialog.getByRole('button', { name: 'В долг', exact: true }).scrollIntoViewIfNeeded();
          await page.keyboard.press('Escape');
          await page.getByRole('button', { name: 'Очистить' }).click().catch(() => {});
        });
      }

      await context.close();
    }
  }
}

await browser.close();
console.log(errors.length ? `Ошибки браузера:\n${errors.join('\n')}` : 'Ошибок в браузере нет');
console.log(failed ? `Не получилось: ${failed}` : 'Все снимки сняты');
process.exitCode = failed || errors.length ? 1 : 0;
