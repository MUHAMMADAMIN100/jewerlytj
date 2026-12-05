import { Receipt } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { photoUrl } from '@/entities/product/api';

/**
 * Картинка строки чека или заказа: фото самого дорогого товара покупки, по
 * нему чек узнают с одного взгляда. Фото нет — прежний значок. Кружок «+2»
 * в углу — сколько ещё товаров в чеке.
 */
export function ReceiptThumb({
  photoId,
  extra,
  muted = false,
  iconClassName,
  icon,
  className,
}: {
  photoId: string | null;
  /** Сколько товаров в чеке, кроме показанного. */
  extra: number;
  /** Удалённый чек: фото серое, как и вся строка. */
  muted?: boolean;
  /** Цвет значка, когда фото нет, — по состоянию чека. */
  iconClassName: string;
  /** Значок вместо фото. По умолчанию — чек. */
  icon?: ReactNode;
  className?: string;
}) {
  // Фото могли удалить, пока список на экране: тогда — значок. Запоминается,
  // какое именно не загрузилось, чтобы новое фото в той же строке показалось.
  const [failedId, setFailedId] = useState<string | null>(null);
  const showPhoto = Boolean(photoId) && failedId !== photoId;

  return (
    <span
      className={cn('relative flex size-10 shrink-0 sm:size-11', className)}
      data-testid="receipt-thumb"
      data-photo={showPhoto ? photoId! : undefined}
    >
      {showPhoto ? (
        <img
          src={photoUrl(photoId!)}
          alt=""
          aria-hidden
          loading="lazy"
          decoding="async"
          onError={() => setFailedId(photoId)}
          className={cn('size-full rounded-2xl bg-bg-subtle object-cover', muted && 'grayscale')}
        />
      ) : (
        <span
          className={cn('flex size-full items-center justify-center rounded-2xl', iconClassName)}
        >
          {icon ?? <Receipt className="size-5" aria-hidden />}
        </span>
      )}

      {extra > 0 && (
        <span
          aria-hidden
          data-testid="receipt-thumb-extra"
          className={cn(
            'absolute -right-1.5 -bottom-1.5 flex h-5 min-w-5 items-center justify-center rounded-full',
            'border-2 border-surface bg-text px-1 text-[11px] leading-none font-bold text-surface nums',
          )}
        >
          +{extra}
        </span>
      )}
    </span>
  );
}
