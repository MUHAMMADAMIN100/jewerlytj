import { Search, X } from 'lucide-react';
import type { InputHTMLAttributes, Ref } from 'react';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';

/**
 * Поле поиска: касса, товары, продажи, приход.
 *
 * Одно на всё приложение, чтобы поиск везде выглядел и вёл себя одинаково:
 * заливка в покое, фирменное кольцо в фокусе, крестик очистки.
 */
export function SearchField({
  value,
  onValueChange,
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  onValueChange: (value: string) => void;
  /** Само поле — например, чтобы окно поставило в него курсор при открытии. */
  ref?: Ref<HTMLInputElement>;
}) {
  const { t } = useTranslation();

  return (
    <div className={cn('relative flex items-center', className)}>
      <Search className="pointer-events-none absolute left-3.5 size-5 text-text-faint" />
      <input
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        placeholder={t('search')}
        aria-label={t('search')}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        {...props}
        className={cn(
          'h-12 w-full rounded-xl border border-transparent bg-bg-subtle pl-11 pr-11 text-base',
          'text-text placeholder:text-text-faint transition-colors',
          'focus:border-brand focus:bg-surface focus:outline-none focus:ring-4 focus:ring-brand/15',
        )}
      />
      {value && (
        <button
          type="button"
          onClick={() => onValueChange('')}
          aria-label={t('close')}
          className="absolute right-2 flex size-9 cursor-pointer items-center justify-center rounded-full text-text-faint transition-colors hover:bg-border-base hover:text-text"
        >
          <X className="size-5" />
        </button>
      )}
    </div>
  );
}
