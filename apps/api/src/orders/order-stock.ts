import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { StockChangedPayload } from '@chrono/shared';

type Tx = Prisma.TransactionClient;

/**
 * Бронь товара под заказы с сайта.
 *
 * Бронь — это обычное уменьшение остатка с движением ORDER_RESERVE: товар
 * ещё на полке, но касса его уже не продаст. Снятие брони — движение
 * ORDER_RELEASE. Так остаток в каталоге всегда показывает, сколько можно
 * продать прямо сейчас, а история товара объясняет каждое изменение.
 */

/** Количество по товарам: один товар мог стоять в заказе двумя строками. */
export function quantitiesByProduct(
  lines: ReadonlyArray<{ productId: string; quantity: number }>,
): Map<string, number> {
  const result = new Map<string, number>();
  for (const line of lines) {
    result.set(line.productId, (result.get(line.productId) ?? 0) + line.quantity);
  }
  return result;
}

export interface LockedProduct {
  id: string;
  stock: number;
  nameRu: string;
  archived: boolean;
}

/**
 * Блокирует строки товаров до конца транзакции.
 *
 * Строки берутся по порядку идентификаторов: две транзакции, бронирующие
 * одни и те же товары, не будут ждать друг друга по кругу. Пока строка
 * заблокирована, второй заказ на последние часы подождёт и увидит, что их
 * уже забронировали.
 */
export async function lockProducts(
  tx: Tx,
  productIds: string[],
): Promise<Map<string, LockedProduct>> {
  if (productIds.length === 0) return new Map();
  const rows = await tx.$queryRaw<LockedProduct[]>`
    SELECT id, stock, "nameRu", archived
    FROM products
    WHERE id = ANY(${productIds}::uuid[])
    ORDER BY id
    FOR UPDATE`;
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * Проверяет, что на складе хватает товара под новую бронь.
 *
 * need — сколько штук добавляется к брони этого заказа по каждому товару.
 */
export function assertEnoughStock(
  locked: Map<string, LockedProduct>,
  need: Map<string, number>,
): void {
  for (const [productId, quantity] of need) {
    if (quantity <= 0) continue;
    const product = locked.get(productId);
    if (!product) throw new BadRequestException('Один из товаров больше не существует');
    if (product.stock < quantity) {
      throw new BadRequestException(
        `Не хватает на складе: «${product.nameRu}» — осталось ${Math.max(0, product.stock)} шт.`,
      );
    }
  }
}

/**
 * Меняет бронь одного товара: delta > 0 — забронировать ещё, delta < 0 —
 * снять часть брони. Каждое изменение пишется в историю товара.
 */
export async function moveReservation(
  tx: Tx,
  params: { productId: string; delta: number; orderId: string; userId: string },
  stockChanges: StockChangedPayload[],
): Promise<void> {
  if (params.delta === 0) return;
  const kind = params.delta > 0 ? 'ORDER_RESERVE' : 'ORDER_RELEASE';
  const updated = await tx.product.update({
    where: { id: params.productId },
    data: { stock: { increment: -params.delta } },
    select: { stock: true },
  });
  await tx.stockMovement.create({
    data: {
      productId: params.productId,
      kind,
      quantityDelta: -params.delta,
      referenceId: params.orderId,
      stockAfter: updated.stock,
      userId: params.userId,
    },
  });
  stockChanges.push({ productId: params.productId, stock: updated.stock, kind });
}
