import * as SelectPrimitive from '@radix-ui/react-select';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { Check, ChevronDown } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { safeAreaBoundary } from '@/shared/lib/safe-area';

export interface SelectOption {
  value: string;
  label: string;
  /**
   * Приписка после названия — например, «41 · 68 шт.». Не обрезается: когда
   * места мало, многоточием сокращается название, а не числа.
   */
  hint?: string;
}

/** Выпадающий список. Высота 48 пикселей — попадание пальцем без промаха. */
export function Select({
  value,
  onValueChange,
  options,
  placeholder,
  label,
  ariaLabel,
  className,
  disabled,
}: {
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  label?: string;
  /** Имя для экранных читалок, когда видимой подписи нет. */
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  const id = useId();

  return (
    <div className="flex w-full flex-col gap-1.5">
      {label && (
        <label htmlFor={id} className="text-sm font-medium text-text-muted">
          {label}
        </label>
      )}

      <SelectPrimitive.Root value={value} onValueChange={onValueChange} disabled={disabled}>
        <SelectPrimitive.Trigger
          id={id}
          aria-label={label ? undefined : ariaLabel}
          className={cn(
            'flex h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-xl',
            'border border-transparent bg-bg-subtle px-3.5 text-base text-text',
            'transition-colors hover:border-border-strong',
            'focus:border-brand focus:bg-surface focus:outline-none focus:ring-4 focus:ring-brand/15',
            'disabled:cursor-not-allowed disabled:opacity-50',
            'data-[placeholder]:text-text-faint',
            className,
          )}
        >
          {/* Классы самому значению Radix не передаёт — ширину держит обёртка:
              длинное название сокращается многоточием, а не вылезает из поля. */}
          <span className="min-w-0 flex-1 truncate text-left">
            <SelectPrimitive.Value placeholder={placeholder} />
          </span>
          <SelectPrimitive.Icon>
            <ChevronDown className="size-4 text-text-faint" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>

        <SelectPrimitive.Portal>
          <SelectPrimitive.Content
            position="popper"
            sideOffset={4}
            // Список остаётся под строкой телефона с часами и не выше
            // свободного места над полем или под ним: на маленьком экране он
            // раньше уезжал за верхний край, и первые пункты было не выбрать.
            // Лишнее прокручивается внутри списка.
            collisionBoundary={safeAreaBoundary()}
            className={cn(
              'z-50 max-h-[min(18rem,var(--radix-select-content-available-height))]',
              'min-w-[var(--radix-select-trigger-width)] overflow-hidden',
              'rounded-2xl border border-border-base/70 bg-surface-raised shadow-float',
              'animate-in-fade',
            )}
          >
            <SelectPrimitive.Viewport className="p-1">
              {options.map((option) => (
                <SelectPrimitive.Item
                  key={option.value}
                  value={option.value}
                  className={cn(
                    'relative flex h-11 cursor-pointer select-none items-center rounded-xl',
                    'pl-3 pr-9 text-base text-text outline-none',
                    'data-[highlighted]:bg-brand-soft data-[highlighted]:text-brand-text',
                  )}
                >
                  {/* Выбранный пункт Radix показывает в поле этой же разметкой. */}
                  <SelectPrimitive.ItemText>
                    {option.hint === undefined ? (
                      option.label
                    ) : (
                      <span className="flex min-w-0 items-baseline gap-1.5">
                        <span className="truncate">{option.label}</span>
                        <span className="nums shrink-0 whitespace-nowrap">· {option.hint}</span>
                      </span>
                    )}
                  </SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="absolute right-3">
                    <Check className="size-4" />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    </div>
  );
}

/** Переключатель с подписью. Нажимается вся строка, а не только тумблер. */
export function Switch({
  checked,
  onCheckedChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: ReactNode;
  hint?: string;
  disabled?: boolean;
}) {
  const id = useId();

  return (
    <label
      htmlFor={id}
      className={cn(
        'flex cursor-pointer items-center justify-between gap-4 rounded-lg py-2',
        disabled && 'cursor-not-allowed opacity-50',
      )}
    >
      <span className="min-w-0">
        <span className="block text-base font-medium text-text">{label}</span>
        {hint && <span className="block text-sm text-text-muted">{hint}</span>}
      </span>

      <SwitchPrimitive.Root
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        className={cn(
          'relative h-7 w-12 shrink-0 cursor-pointer rounded-full transition-colors',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          'data-[state=checked]:bg-brand-gradient data-[state=unchecked]:bg-border-strong',
        )}
      >
        <SwitchPrimitive.Thumb
          className={cn(
            'block size-6 rounded-full bg-white shadow-md transition-transform',
            'translate-x-0.5 data-[state=checked]:translate-x-[1.375rem]',
          )}
        />
      </SwitchPrimitive.Root>
    </label>
  );
}

/** Группа кнопок-переключателей: период отчёта, способ оплаты, тип скидки. */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md',
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: ReactNode }>;
  className?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div
      role="tablist"
      className={cn(
        'inline-flex w-full items-center gap-1 rounded-full bg-bg-subtle p-1',
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex-1 cursor-pointer rounded-full font-semibold transition-all duration-150',
              size === 'sm' ? 'h-9 px-2 text-sm' : 'h-11 px-3 text-base',
              active
                ? 'bg-surface-raised text-text shadow-card'
                : 'text-text-muted hover:text-text',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
