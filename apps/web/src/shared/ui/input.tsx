import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  /** Крупный шрифт для денежных полей. */
  big?: boolean;
}

/**
 * Поле ввода с подписью и ошибкой.
 *
 * Подпись всегда видима, а не спрятана в placeholder: после ввода значения
 * placeholder исчезает, и кассир перестаёт понимать, что за число он видит.
 * Ошибка выводится под самим полем, а не общим списком сверху.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, label, hint, error, leading, trailing, big, id, ...props },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;

  return (
    <div className="flex w-full flex-col gap-1.5">
      {label && (
        <label htmlFor={inputId} className="text-sm font-medium text-text-muted">
          {label}
        </label>
      )}

      <div className="relative flex items-center">
        {leading && (
          <span className="pointer-events-none absolute left-3 text-text-faint [&_svg]:size-5">
            {leading}
          </span>
        )}

        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            // Поле — слоновая кость с тонкой кромкой; в фокусе белеет и
            // получает кромку старого золота с мягким кольцом шампанского.
            'w-full rounded-xl border bg-bg-subtle/80 text-text',
            'transition-[background-color,border-color,box-shadow] duration-200',
            'placeholder:text-text-faint hover:border-border-strong',
            'focus:border-brand-2 focus:bg-surface-raised focus:outline-none focus:ring-4 focus:ring-brand/30',
            'disabled:cursor-not-allowed disabled:opacity-50',
            big ? 'money-display h-16 text-[1.75rem]' : 'h-12 text-base',
            leading ? 'pl-11' : 'pl-3.5',
            trailing ? 'pr-11' : 'pr-3.5',
            error
              ? 'border-danger hover:border-danger focus:border-danger focus:ring-danger/20'
              : 'border-border-base',
            className,
          )}
          {...props}
        />

        {trailing && (
          <span className="absolute right-3 text-text-faint [&_svg]:size-5">{trailing}</span>
        )}
      </div>

      {error ? (
        <p id={`${inputId}-error`} className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${inputId}-hint`} className="text-sm text-text-faint">
          {hint}
        </p>
      ) : null}
    </div>
  );
});
