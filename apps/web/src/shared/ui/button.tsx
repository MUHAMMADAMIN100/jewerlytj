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
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl',
    'font-semibold transition-all duration-150 select-none cursor-pointer',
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
        // Главные действия — с градиентом и цветным свечением: на экране их
        // одно-два, и глаз находит их сразу.
        primary: 'bg-brand-gradient text-on-brand shadow-glow-brand hover:brightness-105',
        // Оплата — самое яркое золото с бегущим бликом: одно главное пятно
        // на экране кассы.
        pay: cn(
          'shine bg-pay-gradient text-on-pay shadow-glow-pay hover:brightness-105',
          'text-lg font-extrabold tracking-tight',
          'disabled:shadow-none',
        ),
        secondary: cn(
          'bg-surface-raised text-text border border-border-base shadow-card',
          'hover:border-border-strong',
        ),
        // Золотой контур — второстепенные действия и выбранная вкладка: бренд
        // виден, но сплошное золото остаётся за главным действием экрана.
        gold: cn(
          'border border-brand/55 bg-surface-raised text-brand-text shadow-card',
          'hover:border-brand hover:bg-brand-soft',
        ),
        ghost: 'text-text-muted hover:bg-bg-subtle hover:text-text',
        danger: 'bg-danger text-on-danger hover:bg-danger-hover',
        dangerSoft: 'bg-danger-soft text-danger hover:brightness-110',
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
