import type { ReactNode } from 'react';
import type { ProductDto } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { Badge } from '@/shared/ui';
import { stockLevel } from './stock-level';

/**
 * Остаток меткой: красной — нет в наличии, жёлтой — заканчивается, иначе
 * просто «N шт.». Одна на «Товары» и кассу, чтобы остаток читался одинаково.
 *
 * shrinkable — только для тесной строки кассы: там метка может сжаться и
 * обрезаться многоточием, чтобы не налезть на цену. В «Товарах» места
 * хватает, и метка всегда видна целиком.
 */
export function StockBadge({
  product,
  shrinkable = false,
  className,
}: {
  product: Pick<ProductDto, 'stock' | 'minStock'>;
  shrinkable?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const level = stockLevel(product);
  const pieces = `${product.stock} ${t('pieces')}`;
  const label = (text: string): ReactNode =>
    shrinkable ? <span className="truncate">{text}</span> : text;

  if (level === 'out') {
    return (
      <Badge tone="danger" className={cn(shrinkable && 'min-w-0', className)}>
        {label(t('outOfStock'))}
      </Badge>
    );
  }
  if (level === 'low') {
    return (
      <Badge tone="warning" className={cn(shrinkable && 'min-w-0', className)}>
        {label(pieces)}
      </Badge>
    );
  }
  return (
    <span
      className={cn(
        'text-sm font-semibold nums text-text-muted',
        shrinkable && 'min-w-0 truncate',
        className,
      )}
    >
      {pieces}
    </span>
  );
}
