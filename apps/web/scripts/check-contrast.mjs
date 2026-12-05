/**
 * Контраст текста на всех экранах, в тёмной и светлой теме, включая
 * подсказки диаграмм и открытые окна. Каждый видимый текст сравнивается с
 * фактическим фоном под ним; ниже 4.5 : 1 (3 : 1 для крупного) — ошибка.
 *
 * Запуск: node scripts/check-contrast.mjs [сайт] [api] [логин] [пароль]
 */
import { chromium, devices } from '@playwright/test';

const [SITE = 'http://localhost:5195', API = 'http://localhost:3010', LOGIN = 'admin', PASSWORD = 'admin12345'] =
  process.argv.slice(2);
const tokens = await (
  await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: LOGIN, password: PASSWORD }),
  })
).json();

/**
 * Расход для окна правки: пока список пуст, окно не открыть, а между
 * прогонами расходы не остаются. Записывается только на локальном стенде —
 * в боевой базе аудит ничего не создаёт, там окно проверяется, если расход
 * уже есть. В конце запись убирается.
 */
const authHeaders = {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${tokens.accessToken}`,
};
let auditExpenseId = null;
if (/\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(API)) {
  const categories = await (
    await fetch(`${API}/api/expense-categories`, { headers: authHeaders })
  ).json();
  const created = await fetch(`${API}/api/expenses`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      id: crypto.randomUUID(),
      amount: 1500,
      categoryId: categories[0].id,
      fromCash: false,
      comment: 'ТЕСТ аудит контраста',
    }),
  });
  if (created.ok) auditExpenseId = (await created.json()).id;
}

/** Выполняется в браузере: список текстов с недостаточным контрастом. */
function audit(scope) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const rgba = (color) => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const lum = ([r, g, b]) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const blend = (top, bottom) => {
    const a = top[3];
    return [0, 1, 2].map((i) => top[i] * a + bottom[i] * (1 - a)).concat(1);
  };
  /** Фон под элементом: полупрозрачные слои смешиваются до первого плотного. */
  const background = (el) => {
    const layers = [];
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== 'none' && !style.backgroundImage.startsWith('url')) return null;
      const color = rgba(style.backgroundColor);
      if (color[3] > 0) layers.push(color);
      if (color[3] >= 0.99) break;
    }
    let result = rgba(document.documentElement.classList.contains('dark') ? getComputedStyle(document.body).backgroundColor : '#fff');
    for (const layer of layers.reverse()) result = blend(layer, result);
    return result;
  };

  const bad = [];
  const root = scope ? document.querySelector(scope) : document.body;
  if (!root) return bad;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent.trim();
    const el = walker.currentNode.parentElement;
    if (!text || !el || seen.has(el)) continue;
    seen.add(el);
    if (el.closest('svg:not(.recharts-surface), [disabled], [aria-disabled="true"], [aria-hidden="true"], .no-contrast-check, #receipt-printable')) continue;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
    let opacity = 1;
    for (let node = el; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
    if (opacity < 0.95) continue; // приглушённые на время загрузки
    const bg = background(el);
    if (!bg) continue; // текст на градиенте проверен отдельно по токенам
    const fg = blend(rgba(style.color), bg);
    const [l1, l2] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    const ratio = (l1 + 0.05) / (l2 + 0.05);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) bad.push(`${ratio.toFixed(2)} «${text.slice(0, 40)}» ${style.color} на rgb(${bg.slice(0, 3).map(Math.round)})`);
  }
  return bad;
}

const browser = await chromium.launch();
let problems = 0;
const report = (tag, list) => {
  for (const line of new Set(list)) {
    problems += 1;
    console.log(`  FAIL ${tag}: ${line}`);
  }
};

for (const mobile of [false, true]) {
  for (const theme of ['dark', 'light']) {
    const tag = `${mobile ? 'телефон' : 'компьютер'}/${theme === 'dark' ? 'тёмная' : 'светлая'}`;
    const context = await browser.newContext({
      ...(mobile ? devices['Pixel 7'] : { viewport: { width: 1440, height: 900 } }),
      locale: 'ru-RU',
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.addInitScript(
      ({ t, theme }) => {
        localStorage.setItem('chrono.theme', theme);
        localStorage.setItem('chrono.accessToken', t.accessToken);
        localStorage.setItem('chrono.refreshToken', t.refreshToken);
        localStorage.setItem('chrono.user', JSON.stringify(t.user));
      },
      { t: tokens, theme },
    );
    for (const path of ['/', '/products', '/out-of-stock', '/sales', '/purchases', '/shift', '/settings/appearance', '/settings/store', '/settings/payments', '/settings/employees', '/settings/sms', '/orders', '/orders?status=SOLD', '/expenses', '/reports']) {
      await page.goto(SITE + path);
      await page.waitForTimeout(1500);
      report(`${tag} ${path}`, await page.evaluate(audit));
    }

    // Подсказки диаграмм: наводим на каждую диаграмму и проверяем подсказку.
    await page.getByRole('tab', { name: 'Месяц' }).click();
    await page.getByText('Топ товаров').waitFor();
    await page.waitForTimeout(800);
    const hovers = [
      ['кольцо', page.locator('.recharts-pie-sector').first()],
      ['по дням', page.locator('.recharts-bar-rectangle').first()],
    ];
    for (const [name, target] of hovers) {
      await target.scrollIntoViewIfNeeded();
      if (name === 'кольцо') {
        // В центре кольца дырка: наводим на само кольцо, у верхнего края.
        const box = await page.locator('.recharts-pie').first().boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.08);
      } else {
        await target.hover({ force: true });
      }
      await page.waitForTimeout(400);
      const visible = await page.locator('.recharts-tooltip-wrapper-visible, .recharts-tooltip-wrapper[style*="visibility: visible"]').count();
      if (!visible) {
        problems += 1;
        console.log(`  FAIL ${tag} подсказка «${name}» не появилась`);
        continue;
      }
      const bad = await page.evaluate(audit, '.recharts-tooltip-wrapper[style*="visibility: visible"]');
      report(`${tag} подсказка «${name}»`, bad);
      if (!bad.length) console.log(`  ok   ${tag} подсказка «${name}»`);
      if (name === 'кольцо') await page.screenshot({ path: `screenshots/contrast-${mobile ? 'phone' : 'desktop'}-${theme}-tooltip.png` });
    }

    // Все окна: отчёты, карточка и форма товара.
    const dialogCheck = async (name, open, testId) => {
      try {
        await open();
        const dialog = testId ? page.getByTestId(testId) : page.getByRole('dialog').last();
        await dialog.waitFor({ timeout: 8000 });
        await page.waitForTimeout(500);
        report(`${tag} окно «${name}»`, await page.evaluate(audit, '[role="dialog"]'));
      } catch (error) {
        problems += 1;
        console.log(`  FAIL ${tag} окно «${name}» не открылось: ${error.message.split('\n')[0]}`);
      }
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached' }).catch(() => {});
    };
    await page.mouse.move(0, 0);
    await dialogCheck('выручка', () => page.getByRole('button', { name: /Выручка/ }).first().click(), 'metric-details');
    await dialogCheck('оплаты', () => page.getByRole('button', { name: /Наличные/ }).first().click(), 'payments-details');
    const card = (title) => page.getByText(title).locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]');
    await dialogCheck('товар', () => card('Топ товаров').getByRole('button').first().click(), 'top-product-details');
    await dialogCheck('кассир', () => card('По кассирам').getByRole('button').first().click(), 'cashier-details');
    // Нажатие ловит весь график: низкий столбец бывает накрыт точкой линии
    // прибыли, поэтому щелчок — принудительный, по столбцу в середине экрана.
    await dialogCheck('день', async () => {
      const bar = page.locator('.recharts-bar-rectangle').first();
      await bar.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await bar.click({ force: true });
    }, 'day-details');
    await dialogCheck('расходы', () => page.getByTestId('report-expenses').getByRole('button').first().click(), 'expense-details');
    await page.goto(SITE + '/products');
    await page.waitForTimeout(1500);
    // Карточку открывает название; фото в строке открывает свой снимок.
    await dialogCheck('карточка товара', () => page.getByTestId('product-card').first().getByTestId('product-open').click(), 'product-details');
    await dialogCheck('новый товар', () => page.getByRole('button', { name: /Новый товар/ }).click());
    await page.goto(SITE + '/sales');
    await page.waitForTimeout(1500);
    await dialogCheck('чек', () => page.getByRole('button', { name: /Чек №/ }).first().click());
    await page.goto(SITE + '/expenses');
    await page.waitForTimeout(1500);
    await dialogCheck('новый расход', () => page.getByTestId('new-expense').click(), 'expense-form');
    if ((await page.getByTestId('expense-row').count()) > 0) {
      await dialogCheck('правка расхода', () => page.getByTestId('expense-row').first().click(), 'expense-form');
    } else {
      console.log(`  ··   ${tag} окно «правка расхода» пропущено: расходов за период нет`);
    }
    await page.getByRole('tab', { name: /Удалённые/ }).click();
    await page.waitForTimeout(1200);
    report(`${tag} расходы: удалённые`, await page.evaluate(audit));

    // Распознавание по фото: снимок часов рисуется прямо на странице. Кнопка
    // есть только на открытой кассе — без смены окно не проверить.
    await page.goto(SITE + '/');
    await page.waitForTimeout(1500);
    const recognizeButton = page.getByRole('button', { name: 'По фото' });
    const cashDeskOpen = await recognizeButton.waitFor({ timeout: 5000 }).then(
      () => true,
      () => false,
    );
    if (!cashDeskOpen) {
      console.log(`  ··   ${tag} окно «распознавание» пропущено: смена не открыта`);
    } else {
      await dialogCheck(
        'распознавание',
        async () => {
          const photo = await page.evaluate(async () => {
            const canvas = new OffscreenCanvas(640, 480);
            const context = canvas.getContext('2d');
            context.fillStyle = '#f4f1ea';
            context.fillRect(0, 0, 640, 480);
            context.fillStyle = '#222222';
            context.fillRect(270, 0, 100, 480);
            context.fillStyle = '#1565c0';
            context.beginPath();
            context.arc(320, 240, 150, 0, Math.PI * 2);
            context.fill();
            const blob = await canvas.convertToBlob({ type: 'image/jpeg' });
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let binary = '';
            for (const byte of bytes) binary += String.fromCharCode(byte);
            return btoa(binary);
          });
          // Ожидание окна выбора и нажатие — вместе: иначе при сбое нажатия
          // ожидание упало бы позже, мимо обработки ошибки.
          const [chooser] = await Promise.all([
            page.waitForEvent('filechooser'),
            recognizeButton.click(),
          ]);
          await chooser.setFiles({
            name: 'shot.jpg',
            mimeType: 'image/jpeg',
            buffer: Buffer.from(photo, 'base64'),
          });
          // Проверяется окно с результатами, а не с кругом загрузки.
          await page
            .getByTestId('recognize-dialog')
            .locator('[data-testid="recognize-match"], [role="alert"]')
            .first()
            .waitFor({ timeout: 60_000 });
        },
        'recognize-dialog',
      );
    }
    await context.close();
  }
}
await browser.close();
if (auditExpenseId) {
  await fetch(`${API}/api/expenses/${auditExpenseId}`, { method: 'DELETE', headers: authHeaders });
}
console.log(problems ? `Текстов с плохим контрастом: ${problems}` : 'Контраст в порядке везде');
process.exitCode = problems ? 1 : 0;
