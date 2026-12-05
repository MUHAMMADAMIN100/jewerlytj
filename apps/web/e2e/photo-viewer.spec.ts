import { expect, test, type Page } from '@playwright/test';
import type { ProductDto } from '@chrono/shared';
import {
  OWNER_STATE,
  emulateInsets,
  ensureShiftOpen,
  escapeRegExp,
  findProductCard,
  insetsFor,
  openCart,
  openCatalog,
  ownerApi,
  waitForPos,
} from './helpers';

/**
 * Фото товара целиком.
 *
 * В списках от снимка видна квадратная вырезка. Нажатие на фото в «Товарах»
 * и в карточке товара открывает снимок в тех пропорциях, как его сняли. На
 * кассе всё по-прежнему: нажатие на фото кладёт товар в корзину.
 *
 * Снимки рисуются в браузере — разного размера и меньше экрана компьютера:
 * так видно, что кадр не обрезан и не растянут.
 */

/**
 * Первые 400 мс после открытия нажатие мимо снимка окно не закрывает: иначе
 * двойное нажатие на фото открывало бы снимок и тут же закрывало его. Человек
 * так быстро не нажмёт, а проверке надо эту паузу переждать.
 */
const DOUBLE_TAP_GUARD = 450;

interface Shot {
  width: number;
  height: number;
}

const PORTRAIT: Shot = { width: 600, height: 800 };
const LANDSCAPE: Shot = { width: 800, height: 500 };

/** Рисует снимок и его уменьшенную копию для списков — как их готовит приложение. */
function paintShot(page: Page, shot: Shot): Promise<{ data: string; thumb: string }> {
  return page.evaluate(({ width, height }) => {
    const paint = (scale: number) => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#1f3a5f';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#e9c46a';
      context.beginPath();
      const radius = Math.min(canvas.width, canvas.height) / 3;
      context.arc(canvas.width / 2, canvas.height / 2, radius, 0, Math.PI * 2);
      context.fill();
      return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]!;
    };
    return { data: paint(1), thumb: paint(320 / Math.max(width, height)) };
  }, shot);
}

/** Товары проверки: после неё убираются вместе с фото. */
const created: string[] = [];

async function productWithShots(page: Page, name: string, shots: Shot[]): Promise<ProductDto> {
  const product = await ownerApi<ProductDto>('/products', {
    method: 'POST',
    body: { nameRu: name, price: 150_000, stock: 3 },
  });
  created.push(product.id);
  for (const shot of shots) {
    await ownerApi(`/products/${product.id}/photos`, {
      method: 'POST',
      body: await paintShot(page, shot),
    });
  }
  return product;
}

/** Открывает «Товары» и находит строку товара. */
async function productCard(page: Page, name: string) {
  await page.goto('/products');
  return findProductCard(page, name, name);
}

const tagged = (name: string) => `${name} ${Date.now().toString().slice(-6)}`;

/** Снимок в окне: настоящий размер кадра и место на экране. */
async function shownPhoto(page: Page) {
  const image = page.getByTestId('photo-viewer-image');
  // Полный кадр проявляется поверх уменьшенной копии — дождаться его.
  await expect(image).toHaveJSProperty('complete', true);
  await expect(image).toHaveCSS('opacity', '1');
  return image.evaluate((node: HTMLImageElement) => {
    const box = node.getBoundingClientRect();
    return {
      naturalWidth: node.naturalWidth,
      naturalHeight: node.naturalHeight,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      fit: getComputedStyle(node).objectFit,
    };
  });
}

/** Кадр показан целиком: полный, в своих пропорциях, на экране и не растянут. */
async function expectWholeShot(page: Page, shot: Shot) {
  await expect(page.getByTestId('photo-viewer-image')).toHaveAttribute(
    'src',
    /\/photos\/[\w-]+$/,
  );
  const photo = await shownPhoto(page);
  expect([photo.naturalWidth, photo.naturalHeight], 'загружен полный кадр').toEqual([
    shot.width,
    shot.height,
  ]);
  expect(photo.width / photo.height, 'пропорции как у снимка').toBeCloseTo(
    shot.width / shot.height,
    2,
  );
  expect(photo.fit, 'кадр вписан, а не обрезан').toBe('contain');

  const viewport = page.viewportSize()!;
  expect(photo.x).toBeGreaterThanOrEqual(0);
  expect(photo.y).toBeGreaterThanOrEqual(0);
  expect(photo.x + photo.width, 'помещается по ширине').toBeLessThanOrEqual(viewport.width + 0.5);
  expect(photo.y + photo.height, 'помещается по высоте').toBeLessThanOrEqual(
    viewport.height + 0.5,
  );
  expect(photo.width, 'не растянут крупнее кадра').toBeLessThanOrEqual(shot.width + 0.5);
}

const scrollTop = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

/**
 * Прокручивает страницу так, как это делает человек: пальцем на телефоне,
 * колесом на компьютере. Палец замирает перед тем, как подняться, — без
 * разгона список не катится дальше сам.
 */
async function scrollBy(page: Page, hasTouch: boolean, x: number, from: number, to: number) {
  if (!hasTouch) {
    await page.mouse.move(x, from);
    await page.mouse.wheel(0, from - to);
    return;
  }
  const session = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove', y: number) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x, y }] });
  await touch('touchStart', from);
  for (let step = 1; step <= 12; step += 1) {
    await touch('touchMove', from + ((to - from) * step) / 12);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(250);
  await touch('touchMove', to);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await session.detach();
}

test.describe('Фото товара целиком', () => {
  test.use({ storageState: OWNER_STATE });

  test.afterEach(async () => {
    for (const id of created.splice(0)) {
      const product = await ownerApi<ProductDto>(`/products/${id}`);
      for (const photoId of product.photoIds) {
        await ownerApi(`/products/${id}/photos/${photoId}`, { method: 'DELETE' });
      }
      await ownerApi(`/products/${id}`, { method: 'DELETE' });
    }
  });

  test('фото в списке открывает снимок в его пропорциях, а не карточку', async ({ page }) => {
    await page.goto('/products');
    const tall = await productWithShots(page, tagged('Снимок e2e вертикальный'), [PORTRAIT]);
    const wide = await productWithShots(page, tagged('Снимок e2e горизонтальный'), [LANDSCAPE]);
    const viewer = page.getByTestId('photo-viewer');

    for (const [product, shot] of [
      [tall, PORTRAIT],
      [wide, LANDSCAPE],
    ] as const) {
      const card = await productCard(page, product.nameRu);
      await card.getByRole('button', { name: 'Открыть фото' }).click();

      await expect(viewer).toBeVisible();
      await expectWholeShot(page, shot);
      await expect(page.getByTestId('product-details')).toHaveCount(0);

      await page.keyboard.press('Escape');
      await expect(viewer).toBeHidden();
    }
  });

  test('снимок закрывается крестиком, клавишей Esc и нажатием мимо него', async ({
    page,
    hasTouch,
  }) => {
    await page.goto('/products');
    const product = await productWithShots(page, tagged('Снимок e2e закрытие'), [PORTRAIT]);
    const card = await productCard(page, product.nameRu);
    const thumb = card.getByRole('button', { name: 'Открыть фото' });
    const viewer = page.getByTestId('photo-viewer');

    await thumb.click();
    await viewer.getByRole('button', { name: 'Закрыть' }).click();
    await expect(viewer).toBeHidden();

    await thumb.click();
    await expect(viewer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();

    // Нажатие по самому снимку окно не закрывает.
    await thumb.click();
    await shownPhoto(page);
    await page.getByTestId('photo-viewer-image').click();
    await page.waitForTimeout(DOUBLE_TAP_GUARD);
    await expect(viewer).toBeVisible();

    // Мимо снимка — в левый нижний угол тёмного поля.
    const viewport = page.viewportSize()!;
    const corner = { x: 6, y: viewport.height - 6 };
    if (hasTouch) await page.touchscreen.tap(corner.x, corner.y);
    else await page.mouse.click(corner.x, corner.y);
    await expect(viewer).toBeHidden();
  });

  test('переход «Назад» закрывает снимок вместе с разделом', async ({ page }) => {
    await page.goto('/sales');
    const product = await productWithShots(page, tagged('Снимок e2e назад'), [PORTRAIT]);
    // В «Товары» — по меню приложения, без перезагрузки страницы: только так
    // «Назад» возвращает в прежний раздел той же открытой страницы.
    await page.getByRole('link', { name: 'Товары', exact: true }).click();
    await expect(page).toHaveURL(/\/products$/);
    const card = await findProductCard(page, product.nameRu, product.nameRu);
    await card.getByRole('button', { name: 'Открыть фото' }).click();
    const viewer = page.getByTestId('photo-viewer');
    await expect(viewer).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/sales$/);
    await expect(viewer).toBeHidden();
  });

  test('двойное нажатие на фото оставляет снимок открытым', async ({ page, hasTouch }) => {
    await page.goto('/products');
    // Узкая полоса: на экране она ниже фото в списке, и второе нажатие
    // приходится мимо снимка — по тёмному полю.
    const product = await productWithShots(page, tagged('Снимок e2e двойное'), [
      { width: 800, height: 300 },
    ]);
    const card = await productCard(page, product.nameRu);
    const box = (await card.getByRole('button', { name: 'Открыть фото' }).boundingBox())!;
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const press = () =>
      hasTouch ? page.touchscreen.tap(point.x, point.y) : page.mouse.click(point.x, point.y);

    await press();
    await page.waitForTimeout(150);
    await press();

    const viewer = page.getByTestId('photo-viewer');
    await expect(viewer, 'второе нажатие снимок не закрыло').toBeVisible();
    const photo = await shownPhoto(page);
    const onPhoto =
      point.x >= photo.x &&
      point.x <= photo.x + photo.width &&
      point.y >= photo.y &&
      point.y <= photo.y + photo.height;
    expect(onPhoto, 'второе нажатие пришлось мимо снимка').toBe(false);

    await page.waitForTimeout(DOUBLE_TAP_GUARD);
    await expect(viewer).toBeVisible();
  });

  test('список под открытым снимком стоит на месте', async ({ page, hasTouch }) => {
    // Низкий экран: три товара на нём не помещаются, и список прокручивается.
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 400 });
    await page.goto('/products');
    const tag = Date.now().toString().slice(-6);
    await productWithShots(page, `Снимок e2e список ${tag} А`, [PORTRAIT]);
    await productWithShots(page, `Снимок e2e список ${tag} Б`, []);
    await productWithShots(page, `Снимок e2e список ${tag} В`, []);

    await page.goto('/products');
    await page.getByRole('textbox', { name: 'Поиск' }).first().fill(`Снимок e2e список ${tag}`);
    await expect(page.getByTestId('product-card')).toHaveCount(3);
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);

    // Без окна тот же жест список прокручивает.
    await scrollBy(page, hasTouch, 300, 300, 150);
    await expect.poll(() => scrollTop(page)).toBeGreaterThan(0);
    await page.evaluate(() => window.scrollTo(0, 0));

    await page.getByRole('button', { name: 'Открыть фото' }).click();
    const photo = await shownPhoto(page);
    // Нажатие могло само подвинуть список, чтобы фото оказалось на экране:
    // сравнивается с тем, где он стоял при открытом снимке.
    const held = await scrollTop(page);

    await scrollBy(page, hasTouch, photo.x + photo.width / 2, 300, 150);
    await page.waitForTimeout(400);
    expect(await scrollTop(page), 'жест по снимку').toBe(held);
    await scrollBy(page, hasTouch, 8, 380, 240);
    await page.waitForTimeout(400);
    expect(await scrollTop(page), 'жест по тёмному полю').toBe(held);

    const viewer = page.getByTestId('photo-viewer');
    await expect(viewer).toBeVisible();
    await viewer.getByRole('button', { name: 'Закрыть' }).click();
    await expect(viewer).toBeHidden();

    // После закрытия список снова прокручивается.
    await page.evaluate(() => window.scrollTo(0, 0));
    await scrollBy(page, hasTouch, 300, 300, 150);
    await expect.poll(() => scrollTop(page)).toBeGreaterThan(0);
  });

  test('в карточке товара снимок открывается поверх неё, карточка остаётся', async ({
    page,
  }) => {
    await page.goto('/products');
    const product = await productWithShots(page, tagged('Снимок e2e карточка'), [
      PORTRAIT,
      LANDSCAPE,
    ]);
    const card = await productCard(page, product.nameRu);
    const viewer = page.getByTestId('photo-viewer');

    // Название по-прежнему открывает карточку.
    await card.getByTestId('product-open').click();
    const details = page.getByTestId('product-details');
    await expect(details).toBeVisible();

    // Фото в шапке карточки — первый снимок товара.
    await details.getByTestId('product-thumb-open').click();
    await expectWholeShot(page, PORTRAIT);
    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();
    await expect(details, 'Esc закрыл только снимок').toBeVisible();

    // Плитка второго фото — свой снимок. Нажатие в левый нижний угол плитки:
    // в правом верхнем лежит крестик удаления.
    const tile = details.getByTestId('product-photo-open').nth(1);
    const box = (await tile.boundingBox())!;
    await tile.click({ position: { x: box.width * 0.3, y: box.height * 0.75 } });
    await expectWholeShot(page, LANDSCAPE);
    await viewer.getByRole('button', { name: 'Закрыть' }).click();
    await expect(viewer).toBeHidden();
    await expect(details).toBeVisible();
    await expect(details.getByTestId('product-photo')).toHaveCount(2);
  });

  test('товар без фото: кружок с буквой открывает карточку', async ({ page }) => {
    await page.goto('/products');
    const product = await productWithShots(page, tagged('Без снимка e2e'), []);
    const card = await productCard(page, product.nameRu);

    await expect(card.getByRole('button', { name: 'Открыть фото' })).toHaveCount(0);
    await card.getByText('Б', { exact: true }).click();

    await expect(page.getByTestId('product-details')).toBeVisible();
    await expect(page.getByTestId('photo-viewer')).toHaveCount(0);
  });

  test('на кассе нажатие на фото кладёт товар в корзину', async ({ page }) => {
    await ensureShiftOpen(page);
    const product = await productWithShots(page, tagged('Снимок e2e касса'), [PORTRAIT]);

    await page.goto('/');
    await waitForPos(page);
    await openCatalog(page);
    await page.getByRole('textbox', { name: 'Поиск' }).first().fill(product.nameRu);
    const row = page
      .getByRole('button', { name: new RegExp(escapeRegExp(product.nameRu)) })
      .first();
    await row.locator('img').first().click();

    await expect(page.getByTestId('photo-viewer')).toHaveCount(0);
    await openCart(page);
    await expect(page.getByTestId('cart-item').filter({ hasText: product.nameRu })).toBeVisible();
    await page.getByRole('button', { name: 'Очистить' }).click();
  });

  test('крестик — ниже строки с часами, высокий снимок — над домашней полоской', async ({
    page,
  }, testInfo) => {
    const insets = insetsFor(testInfo);
    await emulateInsets(page, insets);
    await page.goto('/products');
    // Узкий высокий кадр занимает всю высоту, оставленную под снимок.
    const shot = { width: 400, height: 1000 };
    const product = await productWithShots(page, tagged('Снимок e2e высокий'), [shot]);
    const card = await productCard(page, product.nameRu);
    await card.getByRole('button', { name: 'Открыть фото' }).click();

    await expectWholeShot(page, shot);
    const photo = await shownPhoto(page);
    const close = page.getByTestId('photo-viewer').getByRole('button', { name: 'Закрыть' });
    const button = (await close.boundingBox())!;
    expect(button.y, 'крестик ниже часов').toBeGreaterThanOrEqual(insets.top);
    expect(photo.y, 'крестик не лежит на снимке').toBeGreaterThanOrEqual(
      button.y + button.height,
    );
    expect(photo.y + photo.height, 'снимок над домашней полоской').toBeLessThanOrEqual(
      page.viewportSize()!.height - insets.bottom + 0.5,
    );

    await close.click();
    await expect(page.getByTestId('photo-viewer')).toBeHidden();
  });
});
