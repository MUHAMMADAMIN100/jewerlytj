import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

/** Кнопка-фильтр: период, способ оплаты, банк. */
export function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-semibold whitespace-nowrap',
        'transition-[background-color,border-color,color,box-shadow] duration-200 active:scale-[0.97]',
        active
          ? 'border-brand-2/50 bg-brand-gradient text-on-brand shadow-glow-brand'
          : 'border-border-base bg-surface text-text-muted shadow-card hover:border-border-strong hover:text-text',
      )}
    >
      {children}
    </button>
  );
}

/**
 * Ряд кнопок. Не помещается — прокручивается вбок внутри себя, а не
 * растягивает страницу: на телефоне шесть периодов в строку не влезают.
 */
export function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]"
    >
      {children}
    </div>
  );
}
