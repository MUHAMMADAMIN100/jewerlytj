import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ImageOff, Loader2, X } from 'lucide-react';
import { useState, type CSSProperties, type SyntheticEvent } from 'react';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { usePhotoViewerStore, type ViewedPhoto } from './photo-viewer';

/** Длинная сторона полного кадра: больше система не хранит (см. preparePhoto). */
const FULL_SIDE = 1024;

/**
 * Двойное нажатие на фото: второе нажатие приходит уже по открытому окну и,
 * попав мимо снимка, тут же закрыло бы его. Столько миллисекунд после
 * открытия нажатие по тёмному полю окно не закрывает.
 */
const DOUBLE_TAP_MS = 400;

interface FrameSize {
  width: number;
  height: number;
}

const naturalSize = (event: SyntheticEvent<HTMLImageElement>): FrameSize => ({
  width: event.currentTarget.naturalWidth,
  height: event.currentTarget.naturalHeight,
});

/**
 * Рамка точно по снимку: в его пропорциях, не шире экрана, не выше свободной
 * высоты и не крупнее самого кадра — растянутый снимок выглядел бы мутным.
 */
function frameStyle(size: FrameSize): CSSProperties {
  const ratio = size.width / size.height;
  return {
    aspectRatio: `${size.width} / ${size.height}`,
    width: `min(100%, calc(var(--viewer-height) * ${ratio}), ${size.width}px)`,
  };
}

/**
 * Сам снимок. Пропорции известны раньше, чем приедет полный кадр: их даёт
 * маленькая копия из списка, она уже в кэше. Поэтому рамка сразу встаёт на
 * место и показывает эту копию (размытой), а полный кадр проявляется поверх.
 */
function PhotoFrame({ photo }: { photo: ViewedPhoto }) {
  const { t } = useTranslation();
  const [size, setSize] = useState<FrameSize | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);

  if (failed) {
    return (
      <p
        role="alert"
        className="flex flex-col items-center gap-3 text-center text-base font-medium text-white"
      >
        <ImageOff className="size-10 text-white/70" aria-hidden />
        {t('photoLoadFailed')}
      </p>
    );
  }

  return (
    <>
      {!loaded && (
        <Loader2
          className="pointer-events-none absolute left-1/2 top-1/2 z-10 -ml-4 -mt-4 size-8 animate-spin text-white/80"
          aria-hidden
        />
      )}
      <div
        className={cn(
          'relative shrink-0 overflow-hidden rounded-2xl shadow-float',
          // Пока пропорции неизвестны, рамки на экране нет — только загрузка.
          !size && 'size-0 opacity-0',
        )}
        style={size ? frameStyle(size) : undefined}
        data-testid="photo-viewer-frame"
      >
        {!previewFailed && (
          <img
            src={photo.preview}
            alt=""
            aria-hidden
            onLoad={(event) => {
              // Копия меньше кадра: рамка считается так, будто кадр уже приехал.
              const preview = naturalSize(event);
              const scale = FULL_SIDE / Math.max(preview.width, preview.height, 1);
              setSize(
                (current) =>
                  current ?? {
                    width: Math.round(preview.width * scale),
                    height: Math.round(preview.height * scale),
                  },
              );
            }}
            onError={() => setPreviewFailed(true)}
            className={cn(
              'absolute inset-0 size-full scale-105 object-cover blur-sm',
              loaded && 'opacity-0',
            )}
          />
        )}
        <img
          src={photo.src}
          alt={photo.name}
          onLoad={(event) => {
            setSize(naturalSize(event));
            setLoaded(true);
          }}
          onError={() => setFailed(true)}
          className={cn(
            'relative size-full object-contain transition-opacity duration-200',
            loaded ? 'opacity-100' : 'opacity-0',
          )}
          data-testid="photo-viewer-image"
        />
      </div>
    </>
  );
}

/**
 * Окно просмотра фото товара: снимок целиком, в тех пропорциях, как его
 * сняли, — в списках от него видна только квадратная вырезка.
 *
 * Одно на всё приложение, открывается через openProductPhoto. Закрывается
 * крестиком, нажатием мимо снимка и клавишей Esc; может открыться и поверх
 * карточки товара — та остаётся на месте. Крестик стоит ниже строки телефона
 * с часами, а снимок — ниже крестика: кнопка не закрывает собой кадр.
 */
export function PhotoViewer() {
  const { t } = useTranslation();
  const photo = usePhotoViewerStore((state) => state.photo);
  const openedAt = usePhotoViewerStore((state) => state.openedAt);
  const close = usePhotoViewerStore((state) => state.close);

  return (
    <DialogPrimitive.Root open={photo !== null} onOpenChange={(open) => !open && close()}>
      <DialogPrimitive.Portal>
        {/* Тёмное поле. Оно же держит страницу под окном на месте: без него
            колесо мыши над снимком прокручивало бы список под ним. */}
        <DialogPrimitive.Overlay
          className={cn(
            'fixed inset-0 z-50 bg-black/85 backdrop-blur-sm',
            'data-[state=open]:animate-in-fade',
          )}
        />
        <DialogPrimitive.Content
          // Описания у окна нет: в нём только снимок, а что на нём — говорит
          // заголовок.
          aria-describedby={undefined}
          // Фокус получает само окно, а не крестик: иначе он с порога стоит в
          // кольце фокуса.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
          // Нажатие мимо снимка — по тёмному полю — закрывает окно.
          onClick={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.timeStamp - openedAt < DOUBLE_TAP_MS) return;
            close();
          }}
          className={cn(
            // Окно — весь экран поверх тёмного поля: в нём и снимок, и крестик.
            'fixed inset-0 z-50 flex items-center justify-center',
            'px-4 pt-[calc(4.5rem+env(safe-area-inset-top,0px))]',
            'pb-[calc(1rem+env(safe-area-inset-bottom,0px))]',
            // Свободная высота под снимок — экран без отступов окна.
            '[--viewer-height:calc(100dvh-5.5rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))]',
            'focus:outline-none data-[state=open]:animate-in-fade',
          )}
          data-testid="photo-viewer"
        >
          <DialogPrimitive.Title className="sr-only">
            {t('photos')}: {photo?.name}
          </DialogPrimitive.Title>

          {/* Ключ — адрес снимка: у другого фото загрузка начинается с нуля. */}
          {photo && <PhotoFrame key={photo.src} photo={photo} />}

          <DialogPrimitive.Close
            aria-label={t('close')}
            className={cn(
              'absolute right-4 top-[calc(0.75rem+env(safe-area-inset-top,0px))]',
              'flex size-11 cursor-pointer items-center justify-center rounded-full',
              'bg-white/15 text-white transition-colors hover:bg-white/25',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
            )}
          >
            <X className="size-5" aria-hidden />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
