import { Delete } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';

/**
 * Цифровая клавиатура.
 *
 * Своя, а не системная, по двум причинам: системная на телефоне занимает
 * половину экрана и прячет итог чека, а на компьютере её нет вовсе — кассиру
 * пришлось бы тянуться к мыши, чтобы нажать «очистить».
 */
export function Keypad({
  onDigit,
  onBackspace,
  onClear,
  extraKey,
  className,
}: {
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  onClear?: () => void;
  /** Дополнительная клавиша слева внизу: точка для сумм, пусто для PIN. */
  extraKey?: { label: string; onPress: () => void };
  className?: string;
}) {
  const { t } = useTranslation();
  const keyClass = cn(
    // Цифры — антиквой витрины, как гравировка на ценнике.
    'flex h-14 cursor-pointer items-center justify-center rounded-2xl',
    'border border-border-base bg-surface-raised font-display text-[1.75rem] font-medium text-text shadow-card',
    'transition-[transform,background-color,border-color,box-shadow] duration-150',
    'active:scale-95 active:border-brand-2/60 active:bg-brand-soft active:shadow-none',
    'hover:border-border-strong',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
  );

  return (
    <div className={cn('grid grid-cols-3 gap-3', className)}>
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
        <button key={digit} type="button" className={keyClass} onClick={() => onDigit(digit)}>
          {digit}
        </button>
      ))}

      {extraKey ? (
        <button type="button" className={keyClass} onClick={extraKey.onPress}>
          {extraKey.label}
        </button>
      ) : onClear ? (
        <button
          type="button"
          className={cn(keyClass, 'font-sans text-base text-text-muted')}
          onClick={onClear}
        >
          C
        </button>
      ) : (
        <span />
      )}

      <button type="button" className={keyClass} onClick={() => onDigit('0')}>
        0
      </button>

      <button
        type="button"
        className={cn(keyClass, 'text-text-muted')}
        onClick={onBackspace}
        aria-label={t('erase')}
      >
        <Delete className="size-6" />
      </button>
    </div>
  );
}
