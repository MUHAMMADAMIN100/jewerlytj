import { expect, test, type Page } from '@playwright/test';
import type { PhotoIndexEntry, ProductDto } from '@chrono/shared';
import {
  CASHIER_STATE,
  OWNER_STATE,
  ensureShiftOpen,
  escapeRegExp,
  findProductCard,
  openCart,
  openCatalog,
  ownerApi,
  waitForPos,
} from './helpers';

/**
 * Фото товаров и распознавание по фото.
 *
 * Снимки рисуются прямо в браузере: трое «часов» разной формы и цвета на
 * светлом фоне, как в каталоге. Снимок с кассы — те же часы, повёрнутые,
 * уменьшенные и на сером прилавке. Модель ИИ настоящая, та же, что у кассира.
 */

interface Look {
  shape: 'circle' | 'square' | 'triangle';
  color: string;
}

const LOOKS: Look[] = [
  { shape: 'circle', color: '#c62828' },
  { shape: 'square', color: '#1565c0' },
  { shape: 'triangle', color: '#2e7d32' },
];

interface Drawn {
  /** Файл, как его отдаёт камера телефона. */
  file: Buffer;
  /** Кадр и копия для списков в base64 — для добавления фото через API. */
  data: string;
  thumb: string;
}

async function drawWatch(page: Page, look: Look, onCounter = false): Promise<Drawn> {
  const drawn = await page.evaluate(
    async ({ look, onCounter }) => {
      async function toBase64(canvas: OffscreenCanvas) {
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (const byte of bytes) binary += String.fromCharCode(byte);
        return btoa(binary);
      }

      const canvas = new OffscreenCanvas(900, 700);
      const context = canvas.getContext('2d')!;
      context.fillStyle = onCounter ? '#8a8f99' : '#f4f1ea';
      context.fillRect(0, 0, 900, 700);
      context.translate(450, 350);
      if (onCounter) {
        context.rotate(0.14);
        context.scale(0.82, 0.82);
        context.translate(40, -25);
      }
      // Ремешок, корпус, циферблат и стрелки.
      context.fillStyle = '#222222';
      context.fillRect(-70, -330, 140, 660);
      context.fillStyle = look.color;
      context.beginPath();
      if (look.shape === 'circle') context.arc(0, 0, 190, 0, Math.PI * 2);
      else if (look.shape === 'square') context.rect(-180, -180, 360, 360);
      else {
        context.moveTo(0, -210);
        context.lineTo(200, 170);
        context.lineTo(-200, 170);
        context.closePath();
      }
      context.fill();
      context.fillStyle = '#ffffff';
      context.beginPath();
      context.arc(0, 0, 110, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = '#111111';
      context.lineWidth = 10;
      context.beginPath();
      context.moveTo(0, 0);
      context.lineTo(0, -85);
      context.moveTo(0, 0);
      context.lineTo(60, 20);
      context.stroke();

      const thumb = new OffscreenCanvas(320, 249);
      thumb.getContext('2d')!.drawImage(canvas, 0, 0, 320, 249);
      return { data: await toBase64(canvas), thumb: await toBase64(thumb) };
    },
    { look, onCounter },
  );
  return { ...drawn, file: Buffer.from(drawn.data, 'base64') };
}

/** Три свежих товара на каждый прогон: у товара не больше трёх фото. */
async function createProducts(): Promise<ProductDto[]> {
  const stamp = Date.now().toString().slice(-6);
  const names = ['Часы красные круглые', 'Часы синие квадратные', 'Часы зелёные треугольные'];
  return Promise.all(
    names.map((name, index) =>
      ownerApi<ProductDto>('/products', {
        method: 'POST',
        body: { nameRu: `${name} ${stamp}`, price: (index + 1) * 10_000, stock: 5 },
      }),
    ),
  );
}

/** Товары проверки уходят в архив: их фото не мешают следующим распознаваниям. */
async function archive(products: ProductDto[]) {
  await Promise.all(
    products.map((product) => ownerApi(`/products/${product.id}`, { method: 'DELETE' })),
  );
}

test.describe('Распознавание по фото', () => {
  test.use({ storageState: OWNER_STATE });
  let products: ProductDto[] = [];
  test.beforeEach(async () => {
    products = await createProducts();
  });
  test.afterEach(() => archive(products));

  test('фото в карточке товара, снимок на кассе — товар в корзине', async ({ page }) => {
    // Первый раз модель скачивается целиком.
    test.setTimeout(150_000);
    const [red, blue, green] = products as [ProductDto, ProductDto, ProductDto];
    await page.goto('/products');

    // Двум товарам фото добавлены без отпечатков — будто модель тогда ещё
    // не загрузилась. Касса досчитает их сама.
    for (const [product, look] of [
      [blue, LOOKS[1]],
      [green, LOOKS[2]],
    ] as const) {
      const photo = await drawWatch(page, look!);
      await ownerApi(`/products/${product.id}/photos`, {
        method: 'POST',
        body: { data: photo.data, thumb: photo.thumb },
      });
    }

    // Третьему — через карточку, как это делает владелец.
    const card = await findProductCard(page, red.nameRu, red.nameRu);
    await card.getByRole('button', { name: red.nameRu }).click();
    const photos = page.getByTestId('product-photos');
    await expect(photos).toBeVisible();
    await expect(photos.getByText('До 3 фото с разных сторон')).toBeVisible();
    const photo = await drawWatch(page, LOOKS[0]!);
    await photos
      .getByLabel('Добавить фото')
      .setInputFiles({ name: 'watch.jpg', mimeType: 'image/jpeg', buffer: photo.file });
    await expect(page.getByText('Фото добавлено')).toBeVisible({ timeout: 120_000 });
    await expect(photos.getByTestId('product-photo')).toHaveCount(1);
    await page.keyboard.press('Escape');
    // Вместо буквы в кружке — фото.
    await expect(card.locator('img').first()).toHaveAttribute('src', /\/photos\/[\w-]+\/thumb$/);

    // Касса: кассир снимает часы на прилавке.
    await ensureShiftOpen(page);
    await page.goto('/');
    await waitForPos(page);
    await openCatalog(page);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'По фото' }).click();
    const shot = await drawWatch(page, LOOKS[0]!, true);
    await (await chooser).setFiles({ name: 'shot.jpg', mimeType: 'image/jpeg', buffer: shot.file });

    const dialog = page.getByTestId('recognize-dialog');
    await expect(dialog).toBeVisible();
    const matches = dialog.getByTestId('recognize-match');
    await expect(matches.first()).toBeVisible({ timeout: 60_000 });
    await expect(matches.first()).toContainText(red.nameRu);
    await expect(matches.first()).toContainText('Скорее всего');
    await expect(matches.first().locator('img')).toHaveAttribute('src', /\/thumb$/);
    await matches.first().click();

    await expect(dialog).toBeHidden();
    await expect(
      page.getByText(new RegExp(`Добавлено: ${escapeRegExp(red.nameRu)}`)),
    ).toBeVisible();
    await openCart(page);
    const cartRow = page.getByTestId('cart-item').filter({ hasText: red.nameRu });
    await expect(cartRow).toBeVisible();
    await expect(cartRow.locator('img').first()).toHaveAttribute('src', /\/photos\/[\w-]+\/thumb$/);
    await page.getByRole('button', { name: 'Очистить' }).click();

    // Отпечатки, досчитанные кассой, сохранены: следующий раз считать не придётся.
    await expect
      .poll(async () => {
        const index = await ownerApi<PhotoIndexEntry[]>('/products/photo-index');
        return index.filter(
          (entry) =>
            products.some((product) => product.id === entry.productId) &&
            entry.embeddingModel === 'dinov2-small-q8',
        ).length;
      })
      .toBe(3);
  });

  test('«Искать вручную» закрывает окно, снимок можно переснять', async ({ page }) => {
    test.setTimeout(150_000);
    const [red] = products as [ProductDto];
    await page.goto('/products');
    const photo = await drawWatch(page, LOOKS[0]!);
    await ownerApi(`/products/${red.id}/photos`, {
      method: 'POST',
      body: { data: photo.data, thumb: photo.thumb },
    });

    await ensureShiftOpen(page);
    await page.goto('/');
    await waitForPos(page);
    await openCatalog(page);
    const shot = await drawWatch(page, LOOKS[0]!, true);
    const button = page.getByRole('button', { name: 'По фото' });
    const chooser = page.waitForEvent('filechooser');
    await button.click();
    await (await chooser).setFiles({ name: 'shot.jpg', mimeType: 'image/jpeg', buffer: shot.file });

    const dialog = page.getByTestId('recognize-dialog');
    await expect(dialog.getByTestId('recognize-match').first()).toBeVisible({ timeout: 90_000 });

    // «Снять ещё раз» открывает камеру снова, не закрывая окно.
    const again = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Снять ещё раз' }).click();
    await (await again).setFiles({ name: 'shot2.jpg', mimeType: 'image/jpeg', buffer: shot.file });
    await expect(dialog.getByTestId('recognize-match').first()).toContainText(red.nameRu);

    await page.getByRole('button', { name: 'Искать вручную' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('textbox', { name: 'Поиск' }).first()).toBeVisible();
  });
});

test.describe('Фото в форме нового товара', () => {
  test.use({ storageState: OWNER_STATE });

  test('«Сохранить» сразу после снимка: фото уходит вместе с товаром', async ({ page }) => {
    test.setTimeout(150_000);
    const name = `Часы с фото из формы ${Date.now().toString().slice(-6)}`;
    await page.goto('/products');
    await page
      .getByRole('button', { name: /Новый товар/ })
      .first()
      .click();
    const form = page.getByRole('dialog');
    await form.getByLabel('Название', { exact: true }).fill(name);
    await form.getByLabel('Цена продажи').fill('150');
    const photo = await drawWatch(page, LOOKS[1]!);
    await form
      .getByLabel('Добавить фото')
      .setInputFiles({ name: 'new.jpg', mimeType: 'image/jpeg', buffer: photo.file });
    // Нажатие сразу: пока снимок обрабатывается, кнопка ждёт, и фото не теряется.
    await form.getByRole('button', { name: 'Сохранить' }).click();
    await expect(form).toBeHidden({ timeout: 120_000 });

    const card = await findProductCard(page, name, name);
    await expect(card.locator('img').first()).toHaveAttribute('src', /\/photos\/[\w-]+\/thumb$/);
    const [created] = await ownerApi<ProductDto[]>(`/products?search=${encodeURIComponent(name)}`);
    expect(created?.photoIds).toHaveLength(1);
    await archive(created ? [created] : []);
  });
});

test.describe('Фото товара глазами кассира', () => {
  test.use({ storageState: CASHIER_STATE });
  let products: ProductDto[] = [];
  test.beforeEach(async () => {
    products = await createProducts();
  });
  test.afterEach(() => archive(products));

  test('кассир добавляет и удаляет фото, больше трёх не даёт', async ({ page }) => {
    test.setTimeout(150_000);
    const [red] = products as [ProductDto];
    await page.goto('/products');
    const card = await findProductCard(page, red.nameRu, red.nameRu);
    await card.click();
    const photos = page.getByTestId('product-photos');

    // Три фото за раз — больше у товара не бывает.
    const files = await Promise.all(
      LOOKS.map(async (look, index) => ({
        name: `side-${index}.jpg`,
        mimeType: 'image/jpeg',
        buffer: (await drawWatch(page, look)).file,
      })),
    );
    await photos.getByLabel('Добавить фото').setInputFiles(files);
    await expect(photos.getByTestId('product-photo')).toHaveCount(3, { timeout: 120_000 });
    await expect(photos.getByLabel('Добавить фото')).toHaveCount(0);

    // Удаление — крестик на фото, с подтверждением: «Отмена» фото оставляет.
    const confirmRemoval = page.getByRole('dialog', { name: 'Удалить фото?' });
    await photos.getByRole('button', { name: 'Удалить фото' }).first().click();
    await confirmRemoval.getByRole('button', { name: 'Отмена' }).click();
    await expect(confirmRemoval).toHaveCount(0);
    await expect(photos.getByTestId('product-photo')).toHaveCount(3);

    await photos.getByRole('button', { name: 'Удалить фото' }).first().click();
    await confirmRemoval.getByTestId('confirm-remove-photo').click();
    await expect(page.getByText('Фото удалено')).toBeVisible();
    await expect(photos.getByTestId('product-photo')).toHaveCount(2);
    await expect(photos.getByLabel('Добавить фото')).toHaveCount(1);
  });
});
