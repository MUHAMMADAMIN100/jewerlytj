import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useEffect } from 'react';
import { create } from 'zustand';
import { cn } from '@/shared/lib/cn';

/**
 * Всплывающие уведомления.
 *
 * Собственная реализация вместо библиотеки: нужен ровно один сценарий —
 * короткое сообщение с необязательной кнопкой повтора для неудавшегося чека.
 * Библиотека принесла бы полтора десятка килобайт ради этого.
 */

export type ToastTone = 'success' | 'error' | 'info' | 'warning';

export interface Toast {
  id: string;
  tone: ToastTone;
  message: string;
  action?: { label: string; onClick: () => void };
  /** Миллисекунды до автоскрытия. 0 — не скрывать. */
  duration: number;
}

interface ToastState {
  toasts: Toast[];
  push: (toast: Omit<Toast, 'id' | 'duration'> & { duration?: number }) => string;
  dismiss: (id: string) => void;
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: ({ duration, ...toast }) => {
    const id = crypto.randomUUID();
    set((state) => ({
      // Больше трёх уведомлений на экране кассы только мешают.
      toasts: [...state.toasts.slice(-2), { ...toast, id, duration: duration ?? 3500 }],
    }));
    return id;
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) })),
}));

export const toast = {
  success: (message: string) => useToastStore.getState().push({ tone: 'success', message }),
  error: (message: string, action?: Toast['action']) =>
    useToastStore.getState().push({ tone: 'error', message, action, duration: action ? 0 : 5000 }),
  info: (message: string) => useToastStore.getState().push({ tone: 'info', message }),
  warning: (message: string) => useToastStore.getState().push({ tone: 'warning', message }),
  dismiss: (id: string) => useToastStore.getState().dismiss(id),
};

const ICONS = {
  success: CheckCircle2,
  error: XCircle,
  info: Info,
  warning: AlertTriangle,
} as const;

/** Цвет несёт только кружок с иконкой: сам текст на светлой карточке читается лучше. */
const TONES: Record<ToastTone, string> = {
  success: 'bg-success-soft text-success',
  error: 'bg-danger-soft text-danger',
  info: 'bg-brand-soft text-brand-text',
  warning: 'bg-warning-soft text-warning',
};

function ToastItem({ item }: { item: Toast }) {
  const dismiss = useToastStore((state) => state.dismiss);
  const Icon = ICONS[item.tone];

  useEffect(() => {
    if (item.duration === 0) return;
    const timer = setTimeout(() => dismiss(item.id), item.duration);
    return () => clearTimeout(timer);
  }, [item.id, item.duration, dismiss]);

  return (
    <div
      role="status"
      className={cn(
        'pointer-events-auto flex items-center gap-3 rounded-2xl border border-border-base',
        'bg-surface-raised py-2 pl-3 pr-2 text-text shadow-float',
        'animate-dialog-in',
      )}
    >
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-full',
          TONES[item.tone],
        )}
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <p className="flex-1 text-sm font-semibold">{item.message}</p>

      {item.action && (
        <button
          type="button"
          onClick={() => {
            item.action?.onClick();
            dismiss(item.id);
          }}
          className="flex h-11 shrink-0 cursor-pointer items-center rounded-full border border-brand-2/50 bg-brand-soft px-4 text-sm font-bold text-brand-text transition-colors hover:bg-brand/40"
        >
          {item.action.label}
        </button>
      )}

      <button
        type="button"
        onClick={() => dismiss(item.id)}
        className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-text-faint transition-colors hover:bg-bg-subtle hover:text-text"
        aria-label="Закрыть уведомление"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

export function ToastViewport() {
  const toasts = useToastStore((state) => state.toasts);

  return (
    <div
      className={cn(
        'pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col gap-3 p-4',
        // На телефоне уведомления поднимаются над нижней навигацией, чтобы не
        // перекрывать кнопку оплаты; с домашней полоской панель выше на её
        // высоту.
        'pb-[calc(6rem+env(safe-area-inset-bottom,0px))]',
        'sm:bottom-0 sm:left-auto sm:right-0 sm:w-96 sm:pb-4',
      )}
    >
      {toasts.map((item) => (
        <ToastItem key={item.id} item={item} />
      ))}
    </div>
  );
}
