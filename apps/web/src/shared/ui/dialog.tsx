import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import { cn } from '@/shared/lib/cn';

/**
 * Модальное окно.
 *
 * На телефоне выезжает снизу и прижимается к нижнему краю, на компьютере —
 * появляется по центру. Это одно и то же окно: нижний лист удобнее большому
 * пальцу, а на десктопе он выглядел бы неуместно.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = 'md',
  centered = false,
  initialFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /**
   * Окно по центру и на телефоне, а не лист снизу. Для просмотра карточки:
   * её читают целиком, а не заполняют большим пальцем.
   */
  centered?: boolean;
  /**
   * Что получает фокус при открытии — например, главная кнопка окна, чтобы
   * Enter сразу её нажимал. Без него — как обычно (см. centered).
   */
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  const maxWidth = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-3xl' }[size];

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn(
            // Затемнение тёплое и лёгкое: витрина остаётся видна под окном.
            'fixed inset-0 z-50 bg-overlay backdrop-blur-[3px]',
            // Гаснет плавно, но клики уже пропускает: кассир не ждёт анимацию.
            'data-[state=open]:animate-in-fade data-[state=closed]:animate-out-fade',
            'data-[state=closed]:pointer-events-none',
          )}
        />
        <DialogPrimitive.Content
          // Окно для просмотра получает фокус само, а не первая кнопка в нём:
          // иначе крестик с порога стоит в золотом кольце фокуса. Формы
          // по-прежнему ставят курсор в первое поле.
          onOpenAutoFocus={
            initialFocus
              ? (event) => {
                  if (!initialFocus.current) return;
                  event.preventDefault();
                  initialFocus.current.focus();
                }
              : centered
                ? (event) => {
                    event.preventDefault();
                    (event.currentTarget as HTMLElement | null)?.focus();
                  }
                : undefined
          }
          className={cn(
            // Скругления держит само окно: подвал с подложкой не выходит углами.
            'fixed z-50 flex flex-col overflow-hidden bg-surface shadow-float',
            'border border-border-base',
            'focus:outline-none',
            // Высокое окно не заходит под строку телефона с часами: крестик в
            // его шапке остался бы под ней, и окно было бы не закрыть.
            centered
              ? // По центру на любом экране, с полями 16 px по бокам.
                cn(
                  'inset-x-4 top-1/2 -translate-y-1/2 rounded-3xl',
                  'max-h-[min(85dvh,calc(100dvh-2*env(safe-area-inset-top,0px)-1.5rem))]',
                  'data-[state=open]:animate-dialog-in',
                )
              : // Телефон: лист снизу на всю ширину.
                cn(
                  'inset-x-0 bottom-0 rounded-t-3xl',
                  'max-h-[min(92dvh,calc(100dvh-env(safe-area-inset-top,0px)-0.75rem))]',
                  'data-[state=open]:animate-sheet-up sm:data-[state=open]:animate-dialog-in',
                ),
            // Компьютер: окно по центру.
            'sm:inset-x-auto sm:bottom-auto sm:top-1/2 sm:left-1/2',
            'sm:max-h-[85dvh] sm:w-full sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl',
            maxWidth,
          )}
        >
          {/* Ручка листа: на телефоне подсказывает, что окно — лист поверх
              экрана, а не новая страница. */}
          {!centered && (
            <span
              aria-hidden
              className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-border-strong sm:hidden"
            />
          )}

          <div className="flex items-start justify-between gap-4 border-b border-border-base/80 px-5 pt-5 pb-4">
            <div className="min-w-0">
              <DialogPrimitive.Title className="title-serif text-[1.5rem] text-text">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-0.5 text-sm text-text-muted">
                  {description}
                </DialogPrimitive.Description>
              ) : (
                // Radix предупреждает в консоли об отсутствии описания;
                // скрытый элемент оставляет доступность без лишнего текста.
                <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
              )}
            </div>

            <DialogPrimitive.Close
              className={cn(
                'flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full',
                'border border-border-base bg-surface-raised text-text-muted',
                'transition-[color,border-color,rotate] duration-300 ease-[var(--ease-out-quick)]',
                'hover:rotate-90 hover:border-border-strong hover:text-text',
              )}
              // Метка отличается от кнопки «Закрыть» в подвале окна: иначе
              // на экране два разных действия с одинаковым именем, и
              // программе чтения с экрана их не различить.
              aria-label="Закрыть окно"
            >
              <X className="size-5" />
            </DialogPrimitive.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>

          {footer && (
            <div className="border-t border-border-base/80 bg-bg/60 px-5 py-4 pb-safe">{footer}</div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
