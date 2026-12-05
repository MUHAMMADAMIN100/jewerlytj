import { useState, type MouseEvent } from 'react';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { Avatar } from '@/shared/ui';
import { photoUrl } from './api';
import { openProductPhoto } from './photo-viewer';

/**
 * Картинка товара в списках: фото, если оно есть, иначе цветной кружок с
 * буквой, как раньше. Размер и скругление задаются так же, как кружку, —
 * замена одного на другое не сдвигает строку.
 *
 * С zoomable фото становится кнопкой и открывает снимок целиком — в тех
 * пропорциях, как его сняли (здесь от него видна квадратная вырезка). Кружок
 * с буквой кнопкой не становится: открывать нечего, и нажатие достаётся
 * строке. На кассе zoomable не ставится: там нажатие по строке, и по фото
 * тоже, кладёт товар в корзину.
 */
export function ProductThumb({
  photoId,
  name,
  colorKey,
  className,
  zoomable = false,
}: {
  photoId: string | null | undefined;
  name: string;
  colorKey?: string | null;
  className?: string;
  zoomable?: boolean;
}) {
  const { t } = useTranslation();
  // Фото могли удалить, пока список висел на экране: тогда — кружок.
  const [failed, setFailed] = useState(false);

  if (!photoId || failed) {
    return <Avatar name={name} colorKey={colorKey} className={className} />;
  }

  const image = (
    <img
      src={photoUrl(photoId)}
      alt=""
      aria-hidden
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cn(
        'bg-bg-subtle object-cover',
        zoomable ? 'size-full rounded-[inherit]' : cn('size-11 shrink-0 rounded-2xl', className),
      )}
    />
  );
  if (!zoomable) return image;

  return (
    <button
      type="button"
      // Строка под фото тоже нажимается (открывает карточку товара) — до неё
      // нажатие по фото не доходит.
      onClick={(event: MouseEvent) => {
        event.stopPropagation();
        openProductPhoto(photoId, name);
      }}
      aria-label={t('photoOpen')}
      title={t('photoOpen')}
      className={cn(
        'relative size-11 shrink-0 cursor-zoom-in rounded-2xl',
        // Нажимается и кайма в 4 px вокруг фото: в строке списка оно всего
        // 40 px, пальцем в такой квадрат попасть трудно.
        'after:absolute after:-inset-1',
        'transition-shadow hover:ring-2 hover:ring-brand/60',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        className,
      )}
      data-testid="product-thumb-open"
    >
      {image}
    </button>
  );
}
