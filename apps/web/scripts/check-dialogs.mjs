/**
 * Проверяет каждую форму проекта: отступ в подвале и отсутствие
 * горизонтального переполнения. Ничего не сохраняет — только открывает.
 */
import { chromium, devices } from '@playwright/test';
import { readFileSync } from 'node:fs';

const browser = await chromium.launch();
let bad = 0;

async function probe(name, viewport, open) {
  const ctx = await browser.newContext({
    storageState: JSON.parse(readFileSync('e2e/.auth/owner.json', 'utf8')),
    baseURL: 'http://localhost:5195',
    ...viewport,
  });
  const page = await ctx.newPage();
  try {
    await open(page);
    const dlg = page.getByRole('dialog').last();
    await dlg.waitFor({ timeout: 20000 });
    await page.waitForTimeout(350);

    const footer = dlg.locator('> div').last();
    const padBottom = await footer.evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom));
    const overflow = await dlg.locator('> div').nth(1).evaluate((el) => el.scrollWidth - el.clientWidth);
    const pageOver = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

    const ok = padBottom >= 12 && overflow === 0 && pageOver === 0;
    if (!ok) bad += 1;
    console.log(`${ok ? 'ok   ' : 'ПЛОХО'} ${name}: отступ снизу ${padBottom}px, переполнение формы ${overflow}px, страницы ${pageOver}px`);
  } catch (error) {
    bad += 1;
    console.log(`ПЛОХО ${name}: ${String(error).slice(0, 90)}`);
  }
  await ctx.close();
}

const M = devices['Pixel 7'];
const D = { viewport: { width: 1280, height: 820 } };

const go = (path, heading) => async (page) => {
  await page.goto(path);
  await page.getByRole('heading', { name: heading }).first().waitFor({ timeout: 20000 });
};

const cases = [
  ['товар', go('/products', 'Товары'), async (p) => p.getByRole('button', { name: /Новый товар/ }).click()],
  ['корректировка остатка', go('/products', 'Товары'), async (p) => p.getByTestId('product-card').first().getByRole('button', { name: /^Остаток/ }).click()],
  ['печать этикетки', go('/products', 'Товары'), async (p) => p.getByTestId('product-card').first().getByRole('button', { name: /^Печать/ }).click()],
  ['приход', go('/purchases', 'Приход товара'), async (p) => p.getByRole('button', { name: /Новый приход/ }).click()],
  ['чек из истории', go('/sales', 'История продаж'), async (p) => p.getByText(/Чек № \d+/).first().click()],
  ['новый сотрудник', go('/settings', 'Настройки'), async (p) => p.getByRole('button', { name: /^Добавить$/ }).click()],
  ['смена PIN', go('/settings', 'Настройки'), async (p) => p.getByRole('button', { name: /PIN/ }).first().click()],
];

for (const [name, nav, act] of cases) {
  for (const [label, vp] of [['телефон', M], ['компьютер', D]]) {
    await probe(`${name} (${label})`, vp, async (page) => {
      await nav(page);
      await act(page);
    });
  }
}

console.log(`\nПроблемных форм: ${bad}`);
await browser.close();
process.exitCode = bad === 0 ? 0 : 1;
