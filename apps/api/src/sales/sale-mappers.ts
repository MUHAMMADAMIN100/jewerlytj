import type { SaleItem } from '@prisma/client';
import type { PaymentMethod, SaleItemDto, UserRole } from '@chrono/shared';

/**
 * Строка чека для ответа. Одна на чек и на долг: товары, взятые в долг,
 * должны выглядеть так же, как в самом чеке.
 */
export function saleItemToDto(item: SaleItem, role: UserRole): SaleItemDto {
  return {
    id: item.id,
    productId: item.productId,
    nameRu: item.nameRu,
    nameTj: item.nameTj,
    barcode: item.barcode,
    unitPrice: item.unitPrice,
    // Себестоимость — только владельцу.
    ...(role === 'OWNER' ? { unitCost: item.unitCost } : {}),
    quantity: item.quantity,
    discount: item.discount,
    total: item.total,
    returnedQuantity: item.returnedQuantity,
  };
}

/** Обложка товара — первое фото. Для строк чеков и заказов больше не нужно. */
export const productCoverPhoto = {
  select: { photos: { select: { id: true }, orderBy: { createdAt: 'asc' }, take: 1 } },
} as const;

/**
 * Фото для строки чека или заказа: самый дорогой товар, у которого есть
 * фото, — по нему покупку узнают с одного взгляда. У товаров одной цены
 * берётся тот, что раньше в чеке. Фото нет ни у одного — null, и на экране
 * остаётся значок чека.
 */
export function coverPhotoId(
  items: ReadonlyArray<{ unitPrice: number; product: { photos: ReadonlyArray<{ id: string }> } }>,
): string | null {
  const byPrice = [...items].sort((a, b) => b.unitPrice - a.unitPrice);
  for (const item of byPrice) {
    const photo = item.product.photos[0];
    if (photo) return photo.id;
  }
  return null;
}

/** Порядок оплат в чеке: наличные, безнал, долг — как на кассе. */
const METHOD_ORDER: Record<PaymentMethod, number> = { CASH: 0, CASHLESS: 1, DEBT: 2 };

export function byPaymentOrder<T extends { method: string }>(a: T, b: T): number {
  return METHOD_ORDER[a.method as PaymentMethod] - METHOD_ORDER[b.method as PaymentMethod];
}
