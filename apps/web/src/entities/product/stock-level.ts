import type { ProductDto } from '@chrono/shared';

/**
 * Уровень остатка товара: нет в наличии, заканчивается или в порядке.
 *
 * Одно правило для таблицы, строки на телефоне и карточки товара:
 * «заканчивается» — только у товара с заданным минимумом, как в фильтре и
 * отчёте о заканчивающихся.
 */
export function stockLevel(product: Pick<ProductDto, 'stock' | 'minStock'>): 'out' | 'low' | 'ok' {
  if (product.stock <= 0) return 'out';
  if (product.minStock > 0 && product.stock <= product.minStock) return 'low';
  return 'ok';
}
