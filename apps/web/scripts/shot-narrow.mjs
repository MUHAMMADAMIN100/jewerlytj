import { chromium, devices } from '@playwright/test';
import { readFileSync } from 'node:fs';

const browser = await chromium.launch();
const context = await browser.newContext({
  storageState: JSON.parse(readFileSync('e2e/.auth/owner.json', 'utf8')),
  baseURL: 'http://localhost:5195',
  ...devices['Pixel 7'],
});
const page = await context.newPage();

await page.goto('/products');
await page.getByRole('button', { name: /Новый товар/ }).click();
const dlg = page.getByRole('dialog');
await dlg.waitFor();
await page.waitForTimeout(600);
await page.screenshot({ path: 'screenshots/narrow-product.png' });

const body = dlg.locator('> div').nth(1);
console.log('тело окна:', JSON.stringify(await body.evaluate((el) => ({
  scrollW: el.scrollWidth, clientW: el.clientWidth,
}))));

// Кто шире контейнера
const wide = await body.evaluate((root) => {
  const out = [];
  for (const el of root.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (r.right > root.getBoundingClientRect().right + 1) {
      out.push(el.className.toString().slice(0, 70) + ' | right=' + Math.round(r.right));
    }
  }
  return out.slice(0, 5);
});
console.log('вылезает за край:', JSON.stringify(wide, null, 1));

const footer = dlg.locator('> div').last();
console.log('подвал padding:', await footer.evaluate((el) => getComputedStyle(el).padding));
console.log('низ окна vs низ экрана:', JSON.stringify(await dlg.boundingBox()));
await browser.close();
