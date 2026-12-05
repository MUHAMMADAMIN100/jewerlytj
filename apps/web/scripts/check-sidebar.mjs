/**
 * Боковая панель не уезжает при прокрутке длинных страниц.
 * Запуск: node scripts/check-sidebar.mjs [сайт] [api] [логин] [пароль]
 */
import { chromium } from '@playwright/test';

const [SITE = 'http://localhost:5195', API = 'http://localhost:3010', LOGIN = 'admin', PASSWORD = 'admin12345'] =
  process.argv.slice(2);
const tokens = await (
  await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: LOGIN, password: PASSWORD }),
  })
).json();

const browser = await chromium.launch();
let failed = 0;
for (const [width, height] of [
  [1920, 940],
  [1280, 720],
  [1024, 600],
]) {
  const page = await browser.newPage({ viewport: { width, height }, locale: 'ru-RU' });
  await page.addInitScript((t) => {
    localStorage.setItem('chrono.accessToken', t.accessToken);
    localStorage.setItem('chrono.refreshToken', t.refreshToken);
    localStorage.setItem('chrono.user', JSON.stringify(t.user));
  }, tokens);
  for (const path of ['/sales', '/products', '/reports', '/purchases', '/settings/employees', '/']) {
    await page.goto(SITE + path);
    await page.waitForTimeout(1500);
    const scrollable = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    await page.mouse.move(width / 2, height / 2);
    await page.mouse.wheel(0, 5000);
    await page.waitForTimeout(400);
    const box = await page.locator('aside').boundingBox();
    const scrolled = await page.evaluate(() => scrollY);
    const ok = box && Math.abs(box.y) < 1 && Math.abs(box.y + box.height - height) < 1;
    if (!ok) failed += 1;
    console.log(
      `${ok ? '  ok  ' : '  FAIL'} ${width}x${height} ${path}: прокручено ${scrolled} из ${Math.max(0, scrollable)}, панель ${Math.round(box?.y ?? NaN)}…${Math.round((box?.y ?? 0) + (box?.height ?? 0))}`,
    );
    if (width === 1920 && path === '/sales') {
      await page.screenshot({ path: 'screenshots/sidebar/sales-scrolled.png' });
    }
  }
  await page.close();
}
await browser.close();
console.log(failed ? `Провалено: ${failed}` : 'Панель стоит на месте на всех страницах');
process.exitCode = failed ? 1 : 0;
