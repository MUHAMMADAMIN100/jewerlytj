import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { OrderDto, ProductDto, SaleDto } from '@chrono/shared';
import { OWNER_STATE, ensureShiftOpen, ownerApi } from './helpers';

/**
 * Фото покупки в строке чека: самый дорогой товар с фото, кружок «+N» —
 * сколько ещё товаров, серое фото у удалённого чека, значок — когда фото нет.
 * Снимки рисуются в браузере: у товаров из сквозной проверки фото поддельные.
 */

async function paintJpeg(page: Page, color: string, size: number): Promise<string> {
  return page.evaluate(
    ([color, size]) => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext('2d')!;
      context.fillStyle = color;
      context.fillRect(0, 0, size, size);
      return canvas.toDataURL('image/jpeg', 0.8).split(',')[1]!;
    },
    [color, size] as const,
  );
}

async function productWithPhoto(page: Page, name: string, price: number, color: string | null) {
  const product = await ownerApi<ProductDto>('/products', {
    method: 'POST',
    body: { nameRu: name, price, stock: 10 },
  });
  if (!color) return { product, photoId: null };
  const saved = await ownerApi<ProductDto>(`/products/${product.id}/photos`, {
    method: 'POST',
    body: { data: await paintJpeg(page, color, 480), thumb: await paintJpeg(page, color, 200) },
  });
  return { product, photoId: saved.photoIds[0]! };
}

function sell(products: ProductDto[]) {
  return ownerApi<SaleDto>('/sales', {
    method: 'POST',
    body: {
      id: randomUUID(),
      items: products.map((product) => ({
        productId: product.id,
        quantity: 1,
        unitPrice: product.price,
        discount: 0,
      })),
      orderDiscount: 0,
      payments: [
        { method: 'CASH', amount: products.reduce((sum, product) => sum + product.price, 0) },
      ],
    },
  });
}

async function historyRow(page: Page, number: number) {
  await page.goto('/sales');
  await page.getByTestId('sale-row').first().waitFor();
  await page.getByRole('textbox', { name: 'Найти по номеру чека' }).fill(String(number));
  const row = page.getByTestId('sale-row');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(`Чек № ${number}`);
  return row;
}

test.describe('Фото покупки в строке чека', () => {
  test.use({ storageState: OWNER_STATE });

  test('фото самого дорогого товара, «+N», серое у удалённого, значок без фото', async ({
    page,
  }) => {
    await ensureShiftOpen(page);
    const tag = Date.now().toString().slice(-6);
    const watch = await productWithPhoto(page, `Фото e2e часы ${tag}`, 90_000, '#1f3a5f');
    const battery = await productWithPhoto(page, `Фото e2e батарейка ${tag}`, 1_000, '#2e7d4f');
    const bare = await productWithPhoto(page, `Фото e2e без снимка ${tag}`, 2_000, null);

    // Чек «батарейка + часы»: в строке — часы и кружок «+1».
    const pair = await sell([battery.product, watch.product]);
    const row = await historyRow(page, pair.number);
    const thumb = row.getByTestId('receipt-thumb');
    await expect(thumb).toHaveAttribute('data-photo', watch.photoId!);
    await expect(thumb.locator('img')).toHaveJSProperty('complete', true);
    await expect(thumb.getByTestId('receipt-thumb-extra')).toHaveText('+1');

    // Удалённый чек — то же фото, но серое.
    await ownerApi(`/sales/${pair.id}/cancel`, { method: 'POST' });
    await page.reload();
    const canceledRow = await historyRow(page, pair.number);
    await expect(canceledRow.getByTestId('receipt-thumb').locator('img')).toHaveClass(/grayscale/);

    // Чек без фото — прежний значок, без кружка.
    const plain = await sell([bare.product]);
    const plainRow = await historyRow(page, plain.number);
    await expect(plainRow.getByTestId('receipt-thumb')).not.toHaveAttribute('data-photo', /.+/);
    await expect(plainRow.getByTestId('receipt-thumb').locator('svg')).toBeVisible();
    await expect(plainRow.getByTestId('receipt-thumb-extra')).toHaveCount(0);

    // Самый дорогой без фото — фото следующего: батарейка.
    const mixed = await sell([bare.product, battery.product]);
    const mixedRow = await historyRow(page, mixed.number);
    await expect(mixedRow.getByTestId('receipt-thumb')).toHaveAttribute(
      'data-photo',
      battery.photoId!,
    );

    // И у заказа с сайта.
    const order = await ownerApi<OrderDto>('/orders', {
      method: 'POST',
      body: {
        customerName: `Фото заказ ${tag}`,
        customerPhone: '+992 90 111 44 55',
        items: [
          { productId: battery.product.id, quantity: 1, discount: 0 },
          { productId: watch.product.id, quantity: 1, discount: 0 },
        ],
      },
    });
    await page.goto('/orders');
    await page
      .getByRole('textbox', { name: 'Имя, телефон или номер заказа' })
      .fill(`Фото заказ ${tag}`);
    const orderRow = page.getByTestId('order-row').filter({ hasText: `Фото заказ ${tag}` });
    await expect(orderRow.getByTestId('receipt-thumb')).toHaveAttribute(
      'data-photo',
      watch.photoId!,
    );
    await expect(orderRow.getByTestId('receipt-thumb-extra')).toHaveText('+1');
    await ownerApi(`/orders/${order.id}/cancel`, { method: 'POST' });
  });
});
