/**
 * Снимки ключевых экранов для визуальной проверки.
 *
 * Прогоняет живые сценарии, а не пустые страницы: касса с товаром в корзине и
 * окно оплаты выглядят иначе, чем те же экраны без данных, и смотреть надо
 * именно на них.
 */
import { chromium, devices } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';

const OUT = 'screenshots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();

async function shoot(name, { mobile, theme, steps }) {
  const context = await browser.newContext({
    ...(mobile ? devices['Pixel 7'] : { viewport: { width: 1440, height: 900 } }),
    storageState: JSON.parse(readFileSync('e2e/.auth/owner.json', 'utf8')),
    locale: 'ru-RU',
    colorScheme: theme === 'light' ? 'light' : 'dark',
  });

  const page = await context.newPage();
  await page.addInitScript((value) => {
    localStorage.setItem('chrono.theme', value);
  }, theme);

  await steps(page);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
  await context.close();

  console.log(`снято: ${name}`);
}

const openShift = async (page) => {
  await page.goto('http://localhost:5195/shift');
  await page.getByRole('heading', { name: 'Смена', exact: true }).waitFor();

  const open = page.getByRole('button', { name: 'Открыть смену' });
  // waitFor, а не isVisible: последний проверяет состояние мгновенно и
  // отвечает «нет» на кнопку, которая ещё не отрисовалась.
  const needsOpening = await open
    .waitFor({ state: 'visible', timeout: 4000 })
    .then(() => true)
    .catch(() => false);

  if (needsOpening) {
    await page.getByLabel('Наличные на начало').fill('500');
    await open.click();
    await page.getByText('Должно быть в кассе').waitFor();
  }
};

const fillCart = async (page) => {
  await page.goto('http://localhost:5195/');
  const catalogTab = page.getByRole('button', { name: 'Товары', exact: true });
  if (await catalogTab.isVisible().catch(() => false)) await catalogTab.click();

  for (const [query, name] of [
    ['casio a158wa', 'Casio A158WA-1 ретро серебро'],
    ['батарейка renata 371', 'Батарейка Renata 371'],
    ['ремешок кожаный', 'Ремешок кожаный 20 мм коричневый'],
  ]) {
    await page.getByRole('textbox', { name: 'Поиск' }).first().fill(query);
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: new RegExp(name.slice(0, 20)) }).first().click();
  }

  await page.getByRole('textbox', { name: 'Поиск' }).first().fill('');
  await page.waitForTimeout(300);
};

await shoot('01-kassa-desktop-dark', {
  theme: 'dark',
  steps: async (page) => {
    await openShift(page);
    await fillCart(page);
  },
});

await shoot('02-kassa-desktop-light', {
  theme: 'light',
  steps: async (page) => {
    await openShift(page);
    await page.goto('http://localhost:5195/');
  },
});

await shoot('03-kassa-mobile-catalog', {
  mobile: true,
  theme: 'dark',
  steps: async (page) => {
    await openShift(page);
    await page.goto('http://localhost:5195/');
  },
});

await shoot('04-kassa-mobile-cart', {
  mobile: true,
  theme: 'dark',
  steps: async (page) => {
    await openShift(page);
    await fillCart(page);
    await page.getByRole('button', { name: /^Корзина/ }).click();
  },
});

await shoot('05-oplata-mobile', {
  mobile: true,
  theme: 'dark',
  steps: async (page) => {
    await openShift(page);
    await fillCart(page);
    await page.getByRole('button', { name: /^Корзина/ }).click();
    await page.getByRole('button', { name: /^Оплатить/ }).click();
    await page.getByRole('dialog').waitFor();
  },
});

await shoot('06-tovary-desktop', {
  theme: 'dark',
  steps: async (page) => {
    await page.goto('http://localhost:5195/products');
    await page.getByTestId('product-card').first().waitFor();
  },
});

await shoot('07-otchety-desktop', {
  theme: 'dark',
  steps: async (page) => {
    await page.goto('http://localhost:5195/reports');
    await page.getByRole('heading', { name: 'Отчёты' }).waitFor();
    await page.getByRole('tab', { name: 'Неделя' }).click();
  },
});

await shoot('08-smena-mobile', {
  mobile: true,
  theme: 'light',
  steps: async (page) => {
    await openShift(page);
    await page.goto('http://localhost:5195/shift');
  },
});

await browser.close();
console.log('готово');
