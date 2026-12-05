import { useState, type ReactNode } from 'react';
import { ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import { ApiError, describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { Button, Dialog, toast } from '@/shared/ui';
import {
  photoUrl,
  useAddProductPhoto,
  useProduct,
  useRemoveProductPhoto,
} from '@/entities/product/api';
import { openPhoto, openProductPhoto } from '@/entities/product/photo-viewer';
import { useModelState } from '@/features/recognition/engine';
import { MAX_PHOTOS, preparePhoto, toUpload, type PreparedPhoto } from './prepare';

/** Плитка «Добавить фото»: снять камерой или выбрать из галереи. */
function AddTile({ busy, onFiles }: { busy: boolean; onFiles: (files: File[]) => void }) {
  const { t } = useTranslation();
  const model = useModelState();

  return (
    <label
      className={cn(
        'flex aspect-square cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl',
        'border-2 border-dashed border-border-strong px-2 text-center text-xs font-semibold text-text-muted',
        'transition-colors hover:border-brand hover:text-brand-text',
        busy && 'pointer-events-none',
      )}
    >
      {busy ? (
        <>
          <Loader2 className="size-6 animate-spin" aria-hidden />
          {model.progress !== null ? `${t('aiLoading')}… ${model.progress}%` : t('aiPreparing')}
        </>
      ) : (
        <>
          <ImagePlus className="size-6" aria-hidden />
          {t('addPhoto')}
        </>
      )}
      <input
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        disabled={busy}
        aria-label={t('addPhoto')}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
    </label>
  );
}

/**
 * Плитка фото. От снимка в ней видна квадратная вырезка; нажатие открывает
 * его целиком, крестик в углу — удаляет.
 *
 * Удаление переспрашивает: плитка нажимается целиком, крестик лежит на ней
 * же, и на телефоне его легко задеть, целясь в фото.
 */
function PhotoTile({
  src,
  onOpen,
  onRemove,
}: {
  src: string;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="relative aspect-square overflow-hidden rounded-xl bg-bg-subtle">
      <button
        type="button"
        onClick={onOpen}
        aria-label={t('photoOpen')}
        title={t('photoOpen')}
        // Кольцо фокуса — внутрь: плитка обрезает всё, что выходит за её край.
        className="block size-full cursor-zoom-in focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none"
        data-testid="product-photo-open"
      >
        <img src={src} alt="" className="size-full object-cover" data-testid="product-photo" />
      </button>
      <button
        type="button"
        onClick={() => setConfirming(true)}
        aria-label={t('removePhoto')}
        className="absolute right-1.5 top-1.5 flex size-9 cursor-pointer items-center justify-center rounded-full bg-black/65 text-white transition-colors hover:bg-black/80"
      >
        <X className="size-4" aria-hidden />
      </button>

      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`${t('removePhoto')}?`}
        size="sm"
        centered
        footer={
          // На самом узком телефоне кнопки встают столбиком: таджикские
          // подписи «Бекор кардан» и «Нест кардан» в два столбца не помещаются.
          <div className="grid gap-3 min-[380px]:grid-cols-2">
            <Button variant="secondary" size="lg" block onClick={() => setConfirming(false)}>
              {t('cancel')}
            </Button>
            <Button
              variant="danger"
              size="lg"
              block
              onClick={() => {
                setConfirming(false);
                onRemove();
              }}
              data-testid="confirm-remove-photo"
            >
              <Trash2 />
              {t('delete')}
            </Button>
          </div>
        }
      >
        <img src={src} alt="" className="mx-auto size-40 rounded-2xl bg-bg-subtle object-cover" />
      </Dialog>
    </div>
  );
}

function Section({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <section className="flex flex-col gap-2" data-testid="product-photos">
      <div>
        <p className="text-sm font-medium text-text-muted">{t('photos')}</p>
        <p className="text-xs text-text-faint">{t('photosHint')}</p>
      </div>
      <div className="grid grid-cols-3 gap-3">{children}</div>
    </section>
  );
}

/**
 * Фото товара, который уже сохранён: добавить или удалить. Доступно и
 * владельцу, и кассиру. Список берётся из свежей карточки товара, чтобы
 * новое фото появлялось сразу, а не после повторного открытия.
 */
export function ProductPhotos({
  productId,
  initialPhotoIds,
}: {
  productId: string;
  initialPhotoIds: string[];
}) {
  const { t } = useTranslation();
  const { data: product } = useProduct(productId);
  const photoIds = product?.photoIds ?? initialPhotoIds;
  const addPhoto = useAddProductPhoto();
  const removePhoto = useRemoveProductPhoto();
  const [busy, setBusy] = useState(false);

  async function handleFiles(files: File[]) {
    const room = MAX_PHOTOS - photoIds.length;
    if (room <= 0) {
      toast.error(t('photoLimit'));
      return;
    }
    setBusy(true);
    try {
      for (const file of files.slice(0, room)) {
        const prepared = await preparePhoto(file);
        URL.revokeObjectURL(prepared.preview);
        await addPhoto.mutateAsync({ productId, ...toUpload(prepared) });
      }
      toast.success(t('photoSaved'));
      if (files.length > room) toast.error(t('photoLimit'));
    } catch (error) {
      // Отказ сервера объясняет себя сам; прочее — фото не открылось на устройстве.
      toast.error(error instanceof ApiError ? describeError(error) : t('photoFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section>
      {photoIds.map((photoId) => (
        <PhotoTile
          key={photoId}
          src={photoUrl(photoId)}
          onOpen={() => openProductPhoto(photoId, product ? pickName(product) : t('photos'))}
          onRemove={() =>
            removePhoto.mutate(
              { productId, photoId },
              {
                onSuccess: () => toast.success(t('photoRemoved')),
                onError: (error) => toast.error(describeError(error)),
              },
            )
          }
        />
      ))}
      {photoIds.length < MAX_PHOTOS && (
        <AddTile busy={busy} onFiles={(files) => void handleFiles(files)} />
      )}
    </Section>
  );
}

/**
 * Фото нового товара: товара ещё нет на сервере, поэтому снимки копятся в
 * форме и отправляются сразу после её сохранения.
 *
 * onBusyChange сообщает форме, что снимок ещё обрабатывается: сохранить
 * товар в эту секунду значило бы молча потерять фото.
 */
export function PendingPhotos({
  value,
  onChange,
  onBusyChange,
}: {
  value: PreparedPhoto[];
  onChange: (next: PreparedPhoto[]) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusyState] = useState(false);

  function setBusy(next: boolean) {
    setBusyState(next);
    onBusyChange?.(next);
  }

  async function handleFiles(files: File[]) {
    const room = MAX_PHOTOS - value.length;
    setBusy(true);
    try {
      const prepared: PreparedPhoto[] = [];
      for (const file of files.slice(0, room)) prepared.push(await preparePhoto(file));
      onChange([...value, ...prepared]);
      if (files.length > room) toast.error(t('photoLimit'));
    } catch {
      toast.error(t('photoFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section>
      {value.map((photo, index) => (
        <PhotoTile
          key={photo.preview}
          src={photo.preview}
          // Товара ещё нет на сервере: полный кадр лежит прямо в форме.
          onOpen={() =>
            openPhoto({
              src: `data:image/jpeg;base64,${photo.data}`,
              preview: photo.preview,
              name: t('photos'),
            })
          }
          onRemove={() => {
            URL.revokeObjectURL(photo.preview);
            onChange(value.filter((_, position) => position !== index));
          }}
        />
      ))}
      {value.length < MAX_PHOTOS && (
        <AddTile busy={busy} onFiles={(files) => void handleFiles(files)} />
      )}
    </Section>
  );
}
