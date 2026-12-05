/**
 * Аудит отступов: ищет на каждом экране кнопки, поля и карточки, которые
 * стоят ближе 16 px к краю экрана или к краю своей панели.
 *
 * Глазами такое пропускается легко — на одном экране всё выглядит нормально,
 * а на соседнем кнопка уже прилипла. Поэтому проверка сплошная, по всем
 * экранам и двум ширинам.
 *
 *   node scripts/audit-spacing.mjs
 */
import { chromium, devices } from '@playwright/test';
import { readFileSync } from 'node:fs';

const BASE = 'http://localhost:5195';
const MIN_EDGE = 16;

const browser = await chromium.launch();
let problems = 0;

async function audit(label, viewport, prepare) {
  const ctx = await browser.newContext({
    storageState: JSON.parse(readFileSync('e2e/.auth/owner.json', 'utf8')),
    baseURL: BASE,
    ...viewport,
  });
  const page = await ctx.newPage();
  await prepare(page);
  await page.waitForTimeout(900);

  const found = await page.evaluate((minEdge) => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    const seen = new Set();

    const isVisible = (el) => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
    };

    // Навигация приложения — полоса во всю ширину, её пункты и должны
    // доходить до края.
    const skip = (el) =>
      el.closest('nav') ||
      el.closest('aside') ||
      // Сегментный переключатель — одна составная кнопка.
      el.closest('[role="tablist"]');

    // Элемент внутри прокручиваемой области, обрезанный её краем: его
    // положение зависит от прокрутки, а не от отступов.
    const clipped = (el) => {
      const r = el.getBoundingClientRect();
      let p = el.parentElement;
      while (p && p !== document.body) {
        const st = getComputedStyle(p);
        if (/(auto|scroll)/.test(st.overflowX + st.overflowY)) {
          const pr = p.getBoundingClientRect();
          if (r.left < pr.left - 1 || r.right > pr.right + 1 || r.bottom > pr.bottom + 1 || r.top < pr.top - 1) {
            return true;
          }
          // Ряд, прокручиваемый вбок, — его содержимое и должно уходить за край.
          if (/(auto|scroll)/.test(st.overflowX) && p.scrollWidth > p.clientWidth) return true;
        }
        p = p.parentElement;
      }
      return false;
    };

    const describe = (el) => {
      const text = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 28);
      return `<${el.tagName.toLowerCase()}> «${text}»`;
    };

    const targets = document.querySelectorAll(
      'button, a, input, textarea, [role="combobox"], [data-testid="product-card"]',
    );

    for (const el of targets) {
      if (!isVisible(el) || skip(el) || clipped(el)) continue;
      const r = el.getBoundingClientRect();
      // Относительно края экрана.
      const left = Math.round(r.left);
      const right = Math.round(vw - r.right);

      // Относительно ближайшей панели с рамкой или фоном: подвал окна,
      // полоса вкладок, шапка страницы.
      let panelIssue = '';
      let parent = el.parentElement;
      while (parent && parent !== document.body) {
        const st = getComputedStyle(parent);
        const framed =
          st.position === 'fixed' || st.position === 'sticky' || parent.getAttribute('role') === 'dialog';
        if (framed) {
          const pr = parent.getBoundingClientRect();
          const gaps = {
            сверху: Math.round(r.top - pr.top),
            слева: Math.round(r.left - pr.left),
            справа: Math.round(pr.right - r.right),
            снизу: Math.round(pr.bottom - r.bottom),
          };
          const bad = Object.entries(gaps).filter(([, v]) => v >= 0 && v < 12);
          if (bad.length) panelIssue = bad.map(([k, v]) => `${k} ${v}px от панели`).join(', ');
          break;
        }
        parent = parent.parentElement;
      }

      const edgeIssue =
        left < minEdge || right < minEdge ? `край экрана: слева ${left}px, справа ${right}px` : '';

      const issue = [edgeIssue, panelIssue].filter(Boolean).join('; ');
      if (!issue) continue;

      const key = describe(el) + issue;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(`${describe(el)} — ${issue}`);
    }
    // Соседние кнопки и поля в одном ряду: промежуток меньше 12 px.
    // Составные элементы вроде «− 1 +» пропускаются: их части и должны
    // стоять вплотную.
    for (const row of document.querySelectorAll('div, header, footer, section')) {
      if (!isVisible(row) || skip(row)) continue;
      const kids = [...row.children].filter(
        (k) => isVisible(k) && k.matches('button, a, input, [role="combobox"], div.relative'),
      );
      if (kids.length < 2) continue;
      // Степпер количества: у его кнопок есть подпись «Количество ±1».
      if (row.querySelector(':scope > [aria-label^="Количество"]')) continue;
      for (let i = 1; i < kids.length; i += 1) {
        const a = kids[i - 1].getBoundingClientRect();
        const b = kids[i].getBoundingClientRect();
        const sameRow = Math.abs(a.top - b.top) < 4;
        if (!sameRow) continue;
        const gap = Math.round(b.left - a.right);
        if (gap >= 0 && gap < 12) {
          const line = `${describe(kids[i - 1])} ↔ ${describe(kids[i])} — промежуток ${gap}px`;
          if (!seen.has(line)) {
            seen.add(line);
            out.push(line);
          }
        }
      }
    }
    return out.slice(0, 14);
  }, MIN_EDGE);

  if (found.length) {
    problems += found.length;
    console.log(`\n✗ ${label}`);
    for (const line of found) console.log(`    ${line}`);
  } else {
    console.log(`✓ ${label}`);
  }
  await ctx.close();
}

const phone = devices['Pixel 7'];
const desk = { viewport: { width: 1280, height: 820 } };

/** Открывает смену владельца через API: без неё вместо кассы — заглушка. */
async function openShift(p) {
  await p.goto('/shift');
  await p.waitForTimeout(600);
  await p.evaluate(async () => {
    const token = localStorage.getItem('chrono.accessToken');
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    const current = await fetch('/api/shifts/current', { headers }).then((r) => r.json()).catch(() => null);
    if (!current) {
      await fetch('/api/shifts/open', { method: 'POST', headers, body: JSON.stringify({ openingCash: 0 }) });
    }
  });
}

/** Пометка расхода, который аудит записывает сам и сам же убирает. */
const AUDIT_EXPENSE = 'ТЕСТ аудит отступов';

/**
 * Записывает расход за сегодня, если такого ещё нет: окно правки и разбор в
 * отчёте не открыть, пока список пуст, а между прогонами расходы не остаются.
 */
async function ensureExpense(p) {
  await p.goto('/expenses');
  await p.waitForTimeout(600);
  await p.evaluate(async (comment) => {
    const token = localStorage.getItem('chrono.accessToken');
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
    const json = (path) => fetch(path, { headers }).then((r) => r.json());
    const list = await json(`/api/expenses?from=${today}&to=${today}`);
    if (list.total > 0) return;
    const categories = await json('/api/expense-categories');
    await fetch('/api/expenses', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id: crypto.randomUUID(),
        amount: 1500,
        categoryId: categories[0].id,
        fromCash: false,
        comment,
      }),
    });
  }, AUDIT_EXPENSE);
}

/** Убирает расходы аудита: в отчётах и списках им делать нечего. */
async function removeAuditExpenses() {
  const ctx = await browser.newContext({
    storageState: JSON.parse(readFileSync('e2e/.auth/owner.json', 'utf8')),
    baseURL: BASE,
  });
  const p = await ctx.newPage();
  await p.goto('/expenses');
  await p.waitForTimeout(600);
  await p.evaluate(async (comment) => {
    const token = localStorage.getItem('chrono.accessToken');
    const headers = { Authorization: `Bearer ${token}` };
    const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
    const list = await fetch(`/api/expenses?from=${today}&to=${today}&pageSize=100`, {
      headers,
    }).then((r) => r.json());
    for (const expense of list.items.filter((item) => item.comment === comment)) {
      await fetch(`/api/expenses/${expense.id}`, { method: 'DELETE', headers });
    }
  }, AUDIT_EXPENSE);
  await ctx.close();
}

/** Кладёт пару товаров в корзину, чтобы её панель была заполнена. */
async function fillCart(p) {
  await p.evaluate(async () => {
    const token = localStorage.getItem('chrono.accessToken');
    const list = await fetch('/api/products?limit=2', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
    const items = list.map((prod) => ({
      productId: prod.id, nameRu: prod.nameRu, nameTj: prod.nameTj, barcode: prod.barcode,
      unitPrice: prod.price, quantity: 1, discount: 0, stock: prod.stock, touchedAt: 0,
    }));
    localStorage.setItem('chrono.cart', JSON.stringify({ state: { items, orderDiscount: 0 }, version: 0 }));
  });
}

const page = (path, heading) => async (p) => {
  await p.goto(path);
  if (heading) await p.getByRole('heading', { name: heading }).first().waitFor({ timeout: 20000 }).catch(() => {});
};

const screens = [
  ['касса: каталог', async (p) => {
    await openShift(p);
    await p.goto('/');
  }],
  ['касса: корзина', async (p) => {
    await openShift(p);
    await fillCart(p);
    await p.goto('/');
    await p.waitForTimeout(800);
    const tab = p.getByRole('button', { name: /^Корзина/ });
    if (await tab.isVisible().catch(() => false)) await tab.click();
  }],
  ['товары', page('/products', 'Товары')],
  ['нет в наличии', page('/out-of-stock', 'Нет в наличии')],
  ['оприходовать', async (p) => {
    await page('/out-of-stock', 'Нет в наличии')(p);
    await p.getByRole('button', { name: /^Оприходовать/ }).first().click();
    await p.getByTestId('receive-stock').waitFor();
  }],
  ['продажи', page('/sales', 'История продаж')],
  ['приход', page('/purchases', 'Приход товара')],
  ['отчёты', page('/reports', 'Отчёты')],
  ['настройки', page('/settings', 'Настройки')],
  ['настройки: магазин', page('/settings/store', 'Настройки')],
  ['настройки: сотрудники', page('/settings/employees', 'Настройки')],
  ['смена', page('/shift', 'Смена')],
  ['заказы с сайта', page('/orders', 'Заказы с сайта')],
  ['настройки: смс', page('/settings/sms', 'Настройки')],
  ['расходы', page('/expenses', 'Расходы')],
  ['новый расход', async (p) => {
    await page('/expenses', 'Расходы')(p);
    await p.getByTestId('new-expense').click();
    await p.getByTestId('expense-form').waitFor();
  }],
  ['своя статья', async (p) => {
    await page('/expenses', 'Расходы')(p);
    await p.getByTestId('new-expense').click();
    await p.getByTestId('new-expense-category').click();
    await p.getByTestId('expense-category-name').waitFor();
  }],
  ['правка расхода', async (p) => {
    await ensureExpense(p);
    await page('/expenses', 'Расходы')(p);
    await p.getByTestId('expense-row').first().click();
    await p.getByTestId('expense-form').waitFor();
  }],
  ['расходы в отчёте', async (p) => {
    await ensureExpense(p);
    await page('/reports', 'Отчёты')(p);
    await p.getByTestId('report-expenses').getByRole('button').first().click();
    await p.getByTestId('expense-details').waitFor();
  }],
  ['новый заказ', async (p) => {
    await page('/orders', 'Заказы с сайта')(p);
    await p.getByTestId('new-order').click();
    await p.getByTestId('order-editor').waitFor();
  }],
  ['карточка заказа', async (p) => {
    await page('/orders?status=SOLD', 'Заказы с сайта')(p);
    await p.getByTestId('order-row').first().click();
    await p.getByTestId('order-details').waitFor();
  }],
  ['форма товара', async (p) => {
    await page('/products', 'Товары')(p);
    await p.getByRole('button', { name: /Новый товар/ }).click();
  }],
  ['форма прихода', async (p) => {
    await page('/purchases', 'Приход товара')(p);
    await p.getByRole('button', { name: /Новый приход/ }).click();
  }],
  ['оплата', async (p) => {
    await openShift(p);
    await fillCart(p);
    await p.goto('/');
    await p.waitForTimeout(700);
    const tab = p.getByRole('button', { name: /^Корзина/ });
    if (await tab.isVisible().catch(() => false)) await tab.click();
    await p.getByRole('button', { name: /^Оплатить/ }).first().click();
  }],
  ['скидка на чек', async (p) => {
    await openShift(p);
    await fillCart(p);
    await p.goto('/');
    await p.waitForTimeout(700);
    const tab = p.getByRole('button', { name: /^Корзина/ });
    if (await tab.isVisible().catch(() => false)) await tab.click();
    await p.getByRole('button', { name: 'Скидка на чек' }).click();
  }],
  ['корректировка остатка', async (p) => {
    await page('/products', 'Товары')(p);
    await p.getByTestId('product-card').first().getByRole('button', { name: 'Остаток' }).click();
  }],
  ['карточка товара', async (p) => {
    await page('/products', 'Товары')(p);
    await p.waitForTimeout(600);
    await p.getByTestId('product-card').first().getByTestId('product-open').click();
    await p.getByTestId('product-details').waitFor();
  }],
  ['печать этикетки', async (p) => {
    await page('/products', 'Товары')(p);
    await p.getByTestId('product-card').first().getByRole('button', { name: 'Печать' }).click();
  }],
  ['редактирование товара', async (p) => {
    await page('/products', 'Товары')(p);
    await p.getByTestId('product-card').first().getByRole('button', { name: 'Изменить' }).click();
  }],
  ['чек из истории', async (p) => {
    await page('/sales', 'История продаж')(p);
    await p.getByText(/Чек № \d+/).first().click();
  }],
  ['возврат', async (p) => {
    await page('/sales', 'История продаж')(p);
    // Берётся первый чек, по которому ещё есть что вернуть: у полностью
    // возвращённого кнопки «Возврат» нет.
    const receipts = p.getByText(/Чек № \d+/);
    // Заголовок появляется раньше списка: без ожидания count() видел ноль
    // чеков, пока ответ сервера ещё шёл.
    await receipts.first().waitFor({ timeout: 15000 }).catch(() => {});
    const count = Math.min(await receipts.count(), 10);
    for (let i = 0; i < count; i += 1) {
      await receipts.nth(i).click();
      const button = p.getByRole('dialog').getByRole('button', { name: 'Возврат' });
      // isVisible не ждёт: окно чека ещё открывается, и кнопку не видно.
      if (await button.waitFor({ timeout: 1500 }).then(() => true, () => false)) {
        await button.click();
        return;
      }
      await p.keyboard.press('Escape');
    }
    throw new Error('нет чека, доступного для возврата');
  }],
  ['новый сотрудник', async (p) => {
    await page('/settings/employees', 'Настройки')(p);
    await p.getByRole('button', { name: /^Добавить$/ }).click();
  }],
  ['смена пароля', async (p) => {
    await page('/settings/employees', 'Настройки')(p);
    await p.getByRole('button', { name: /^Сменить пароль/ }).first().click();
  }],
  ['закрытие смены', async (p) => {
    await openShift(p);
    await p.goto('/shift');
    await p.getByRole('button', { name: 'Закрыть смену', exact: true }).click();
  }],
];

for (const [name, prepare] of screens) {
  await audit(`${name} — телефон`, phone, prepare);
  await audit(`${name} — компьютер`, desk, prepare);
}
await removeAuditExpenses();

// Экран входа проверяется без сохранённой сессии.
for (const [label, vp] of [['телефон', phone], ['компьютер', desk]]) {
  const ctx = await browser.newContext({ baseURL: BASE, ...vp });
  const p = await ctx.newPage();
  await p.goto('/login');
  await p.getByLabel('Логин').waitFor();
  const vw = p.viewportSize()?.width ?? 0;
  const bad = [];
  for (const el of await p.locator('button, input').all()) {
    const box = await el.boundingBox();
    if (!box) continue;
    if (box.x < 16 || vw - (box.x + box.width) < 16) bad.push(Math.round(box.x));
  }
  if (bad.length) problems += bad.length;
  console.log(`${bad.length ? '✗' : '✓'} вход — ${label}${bad.length ? `: ${bad.length} элементов у края` : ''}`);
  await ctx.close();
}

console.log(`\nНарушений: ${problems}`);
await browser.close();
process.exitCode = problems === 0 ? 0 : 1;
