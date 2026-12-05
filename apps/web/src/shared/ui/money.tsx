import { formatMoney, type Diram } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';

interface MoneyProps {
  value: Diram;
  className?: string;
  /** Дописать « с.» после числа. */
  currency?: boolean;
  /** Показывать «+» у положительных значений — для расхождений и прибыли. */
  signed?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'hero';
  tone?: 'default' | 'muted' | 'success' | 'warning' | 'danger' | 'brand' | 'pay' | 'inverse';
}

const SIZES: Record<NonNullable<MoneyProps['size']>, string> = {
  sm: 'text-sm',
  md: 'text-base',
  lg: 'text-xl font-semibold',
  // Крупные суммы — цифрами обычной ширины, без просветов между ними
  // (см. .money-display).
  xl: 'money-display text-[2rem] leading-none font-bold',
  hero: 'money-display text-[3.25rem] leading-none font-bold',
};

const TONES: Record<NonNullable<MoneyProps['tone']>, string> = {
  default: 'text-text',
  muted: 'text-text-muted',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  brand: 'text-brand-text',
  pay: 'text-pay',
  /** На фирменном градиенте. */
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
}: MoneyProps) {
  const text = formatMoney(value, { withCurrency: currency });
  const prefix = signed && value > 0 ? '+' : '';

  return (
    <span className={cn('nums whitespace-nowrap', SIZES[size], TONES[tone], className)}>
      {prefix}
      {text}
    </span>
  );
}
