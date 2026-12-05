import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/shared/lib/cn';

/**
 * Кнопка.
 *
 * Все размеры начинаются от 44 пикселей по высоте — меньше кассир не
 * попадает пальцем, особенно в спешке у очереди.
 */
const buttonVariants = cva(
  cn(
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full',
    'font-semibold select-none cursor-pointer',
    'transition-[background-color,border-color,color,box-shadow,transform,filter] duration-200 ease-[var(--ease-out-quick)]',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
    'disabled:pointer-events-none disabled:opacity-45',
    // Лёгкое вдавливание при нажатии: на телефоне это единственная обратная
    // связь до того, как придёт ответ сервера.
    'active:scale-[0.97]',
    '[&_svg]:pointer-events-none [&_svg]:shrink-0',
  ),
  {
    variants: {
      variant: {
        // Главное действие окна — графит, как чернила на ценнике: на светлой
        // витрине его видно сразу, а золото остаётся за оплатой.
        primary: cn(
          'bg-ink text-on-ink shadow-[0_1px_0_oklch(100%_0_0/0.12)_inset,0_8px_18px_-10px_oklch(25%_0.02_65/0.6)]',
          'hover:bg-ink-hover hover:-translate-y-px',
        ),
        // Оплата — самое богатое золото с одним бликом при появлении: одно главное пятно
        // на экране кассы.
        pay: cn(
          'shine bg-pay-gradient text-on-pay shadow-glow-pay hover:brightness-[1.04] hover:-translate-y-px',
          'text-lg font-bold tracking-tight',
          'disabled:shadow-none disabled:saturate-50',
        ),
        // Белый лоток с кромкой шампанского.
        secondary: cn(
          'bg-surface-raised text-text border border-border-base shadow-card',
          'hover:border-border-strong hover:shadow-raised',
        ),
        // Золотой контур — второстепенные фирменные действия: бренд виден,
        // но сплошное золото остаётся за оплатой.
        gold: cn(
          'border border-brand-2/55 bg-surface-raised text-brand-text shadow-card',
          'hover:border-brand-2 hover:bg-brand-soft',
        ),
        ghost: 'text-text-muted hover:bg-bg-subtle hover:text-text',
        danger: 'bg-danger text-on-danger hover:bg-danger-hover',
        dangerSoft: 'bg-danger-soft text-danger hover:bg-danger/12',
        outline: 'border border-border-strong text-text hover:bg-bg-subtle',
      },
      size: {
        sm: 'h-11 px-3 text-sm [&_svg]:size-4',
        md: 'h-12 px-4 text-base [&_svg]:size-5',
        lg: 'h-14 px-6 text-lg [&_svg]:size-5',
        xl: 'h-16 px-8 text-xl [&_svg]:size-6',
        icon: 'h-11 w-11 [&_svg]:size-5',
        iconLg: 'h-14 w-14 [&_svg]:size-6',
      },
      block: {
        true: 'w-full',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, block, asChild, loading, children, disabled, ...props },
  ref,
) {
  const Component = asChild ? Slot : 'button';

  return (
    <Component
      ref={ref}
      className={cn(buttonVariants({ variant, size, block }), className)}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? (
        <>
          <Loader2 className="animate-spin" aria-hidden />
          {children}
        </>
      ) : (
        children
      )}
    </Component>
  );
});
