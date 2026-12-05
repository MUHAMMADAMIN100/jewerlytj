import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

/** Карточка — базовая поверхность для группировки содержимого. */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-[1.25rem] border border-border-base bg-surface shadow-card',
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-3 border-b border-border-base/80 px-5 py-3.5',
        className,
      )}
      {...props}
    />
  );
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2
      className={cn('title-serif text-[1.25rem] text-text', className)}
      {...props}
    />
  );
}

export function CardBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-4 sm:p-5', className)} {...props} />;
}

type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-bg-subtle text-text-muted border-border-base',
  brand: 'bg-brand-soft text-brand-text border-brand/60',
  success: 'bg-success-soft text-success border-transparent',
  warning: 'bg-warning-soft text-warning border-transparent',
  danger: 'bg-danger-soft text-danger border-transparent',
};

/** Ярлык статуса: остаток, роль, способ оплаты. */
export function Badge({
  tone = 'neutral',
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5',
        'text-xs font-semibold whitespace-nowrap',
        BADGE_TONES[tone],
        className,
      )}
      {...props}
    />
  );
}

/** Состояние «ничего нет» с подсказкой, что делать дальше. */
export function EmptyState({
  icon,
  title,
  hint,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  hint?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 px-6 py-14 text-center',
        className,
      )}
    >
      {/* Иконка в атласном круге с кромкой шампанского: пустой экран
          выглядит задуманным, а не сломанным. */}
      {icon && (
        <div className="flex size-20 items-center justify-center rounded-full bg-satin text-brand-text hairline-gold animate-seal [&_svg]:size-8 [&_svg]:stroke-[1.5]">
          {icon}
        </div>
      )}
      <div className="space-y-1">
        <p className="title-serif text-lg text-text">{title}</p>
        {hint && <p className="max-w-xs text-sm text-text-muted">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

/**
 * Заглушка на время загрузки.
 *
 * Занимает то же место, что и будущее содержимое: без этого список товаров
 * подпрыгивает в момент появления данных, и кассир промахивается по кнопке.
 */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('shimmer rounded-xl', className)}
      aria-hidden
      {...props}
    />
  );
}
