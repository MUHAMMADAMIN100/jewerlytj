import { useRef, useState } from 'react';
import { ScanSearch } from 'lucide-react';
import { formatMoney, type ProductDto } from '@chrono/shared';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { Button, toast } from '@/shared/ui';
import { preloadModel } from './engine';
import { RecognizeDialog } from './RecognizeDialog';

/**
 * Кнопка «По фото»: снять товар и выбрать его из похожих.
 *
 * Камера — системная, через поле выбора файла с capture: на телефоне сразу
 * открывается съёмка основной камерой, на компьютере — выбор снимка.
 * Модель начинает грузиться, как только кассир нажал кнопку, — пока он
 * наводит камеру, она успевает подготовиться.
 */
export function RecognizeButton({
  onPick,
  className,
  block,
}: {
  onPick: (product: ProductDto) => void;
  className?: string;
  block?: boolean;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);

  function openCamera() {
    void preloadModel().catch(() => undefined);
    input.current?.click();
  }

  return (
    <>
      <Button
        variant="secondary"
        size="md"
        block={block}
        className={className}
        onClick={openCamera}
      >
        <ScanSearch />
        {t('recognizeByPhoto')}
      </Button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        aria-label={t('recognizeByPhoto')}
        data-testid="recognize-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Сброс значения: тот же снимок можно выбрать ещё раз.
          event.target.value = '';
          if (file) setPhoto(file);
        }}
      />
      <RecognizeDialog
        photo={photo}
        onClose={() => setPhoto(null)}
        onRetake={() => input.current?.click()}
        onPick={(product) => {
          onPick(product);
          toast.success(`${t('scanAdded')}: ${pickName(product)} · ${formatMoney(product.price)}`);
          setPhoto(null);
        }}
      />
    </>
  );
}
