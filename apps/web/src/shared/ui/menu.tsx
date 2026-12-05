import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from 'react';
import { cn } from '@/shared/lib/cn';
import { safeAreaBoundary } from '@/shared/lib/safe-area';

/**
 * Выпадающее меню действий — за кнопкой «⋯» там, где строка целиком уже
 * занята одним действием (на кассе — «в корзину»).
 *
 * Radix берёт на себя клавиатуру, закрытие по Escape и по нажатию мимо;
 * здесь только вид: та же плашка и скругления, что у окон.
 */
export const Menu = DropdownMenu.Root;
export const MenuTrigger = DropdownMenu.Trigger;

export const MenuContent = forwardRef<
  ElementRef<typeof DropdownMenu.Content>,
  ComponentPropsWithoutRef<typeof DropdownMenu.Content>
>(function MenuContent({ className, align = 'end', sideOffset = 6, ...props }, ref) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        ref={ref}
        align={align}
        sideOffset={sideOffset}
        // Меню не заходит под строку телефона с часами.
        collisionBoundary={safeAreaBoundary()}
        // Не под нижней навигацией и не под окнами.
        className={cn(
          'z-50 min-w-44 rounded-2xl border border-border-base/70 bg-surface-raised p-1.5 shadow-float',
          'animate-in-fade',
          className,
        )}
        {...props}
      />
    </DropdownMenu.Portal>
  );
});

export const MenuItem = forwardRef<
  ElementRef<typeof DropdownMenu.Item>,
  ComponentPropsWithoutRef<typeof DropdownMenu.Item> & { tone?: 'default' | 'danger' }
>(function MenuItem({ className, tone = 'default', ...props }, ref) {
  return (
    <DropdownMenu.Item
      ref={ref}
      className={cn(
        // Пункт не ниже 44 px: меню нажимают пальцем.
        'flex h-11 cursor-pointer select-none items-center gap-3 rounded-xl px-3 text-[15px] font-semibold outline-none',
        '[&_svg]:size-5 [&_svg]:shrink-0',
        tone === 'danger'
          ? 'text-danger data-[highlighted]:bg-danger-soft'
          : 'text-text data-[highlighted]:bg-bg-subtle',
        className,
      )}
      {...props}
    />
  );
});
