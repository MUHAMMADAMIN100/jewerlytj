import { formatMoney, type Diram } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { useCountUp } from '@/shared/lib/use-count-up';

interface MoneyProps {
  value: Diram;
  className?: string;
  /** Дописать « с.» после числа. */
  currency?: boolean;
  /** Показывать «+» у положительных значений — для расхождений и прибыли. */
  signed?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'hero';
  tone?: 'default' | 'muted' | 'success' | 'warning' | 'danger' | 'brand' | 'pay' | 'inverse';
  /**
   * Досчитывать до нового значения, а не перескакивать: итог корзины,
   * сдача, итоги отчёта. `true` — считать только смену значения, число —
   * ещё и при первом показе, от этого значения (обычно 0).
   */
  animate?: boolean | number;
}

const SIZES: Record<NonNullable<MoneyProps['size']>, string> = {
  sm: 'text-sm',
  md: 'text-base',
  lg: 'text-xl font-semibold',
  // Крупные суммы — антиквой витрины (см. .money-display).
  xl: 'money-display text-[2.125rem] leading-none',
  hero: 'money-display text-[3.5rem] leading-none',
};

const TONES: Record<NonNullable<MoneyProps['tone']>, string> = {
  default: 'text-text',
  muted: 'text-text-muted',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  brand: 'text-brand-text',
  pay: 'text-pay',
  /** На золотой подложке. */
  inverse: 'text-on-brand',
};

/**
 * Денежная сумма.
 *
 * Цифры ровные по высоте и обычной ширины (см. .nums в index.css): у Onest
 * табличная единица окружена просветом, и «108.00» читалось как «1 08.00».
 */
export function Money({
  value,
  className,
  currency = false,
  signed = false,
  size = 'md',
  tone = 'default',
  animate = false,
}: MoneyProps) {
  const counted = useCountUp(value, {
    from: typeof animate === 'number' ? animate : undefined,
    duration: animate ? 520 : 0,
  });
  const shown = animate === false ? value : counted;
  const text = formatMoney(shown as Diram, { withCurrency: currency });
  const prefix = signed && value > 0 ? '+' : '';

  return (
    <span className={cn('nums whitespace-nowrap', SIZES[size], TONES[tone], className)}>
      {prefix}
      {text}
    </span>
  );
}
