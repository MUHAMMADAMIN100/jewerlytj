import { forwardRef, Suspense, useEffect, useState } from 'react';
import { AlertTriangle, Camera } from 'lucide-react';
import { normalizeScannedBarcode, type ProductDto } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { lazyWithReload } from '@/shared/lib/lazy-with-reload';
import { Button, Dialog, Input } from '@/shared/ui';
import { findProductByBarcode } from '@/entities/product/api';
import { primeScanSound } from '@/features/scanner/scan-sound';

// Сканер тянет за собой библиотеку распознавания и не нужен, пока форма
// закрыта. Поэтому он грузится вместе с открытием формы — фоном, чтобы к
// нажатию на камеру уже быть готовым.
const loadScanner = () => import('@/features/scanner/CameraScanner');
const CameraScanner = lazyWithReload(() =>
  loadScanner().then((module) => ({ default: module.CameraScanner })),
);

/**
 * Поле штрихкода в карточке товара.
 *
 * Код попадает сюда тремя путями, и все три ведут к одному: поле заполнено,
 * курсор переходит к названию.
 *
 * — камера телефона: кнопка в поле открывает сканер, первый распознанный код
 *   закрывает его (тот же сканер, что и на кассе: писк, галочка, закрытие);
 * — USB-сканер: он «печатает» код и жмёт Enter. Enter здесь не отправляет
 *   форму, а только переводит курсор дальше;
 * — ввод руками.
 *
 * Сразу после ввода код сверяется с базой. Узнать, что товар уже заведён,
 * лучше до того, как вбиты название и цена, а не при нажатии «Сохранить».
 */
export const BarcodeField = forwardRef<
  HTMLInputElement,
  {
    value: string;
    onChange: (value: string) => void;
    /** Код введён окончательно — пора переходить к следующему полю. */
    onComplete: () => void;
    /** Открыть уже заведённый товар с этим кодом. */
    onOpenExisting: (product: ProductDto) => void;
    /** Подпись кнопки у найденного товара; без неё — «Открыть». */
    existingLabel?: string;
    /** Код самого редактируемого товара — его дубликатом не считаем. */
    ownBarcode?: string;
    autoFocus?: boolean;
    hint?: string;
  }
>(function BarcodeField(
  { value, onChange, onComplete, onOpenExisting, existingLabel, ownBarcode, autoFocus, hint },
  ref,
) {
  const { t } = useTranslation();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [duplicate, setDuplicate] = useState<ProductDto | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadScanner()
        .then((module) => module.preloadScanner())
        .catch(() => undefined);
    }, 300);
    return () => window.clearTimeout(timer);
  }, []);

  // Открыли найденный товар — его код теперь «свой», предупреждение снимаем.
  useEffect(() => {
    setDuplicate(null);
  }, [ownBarcode]);

  async function check(raw: string) {
    const code = normalizeScannedBarcode(raw);
    if (!code || code === ownBarcode) {
      setDuplicate(null);
      return;
    }
    try {
      setDuplicate(await findProductByBarcode(code));
    } catch {
      // 404 — кода в базе нет, это и есть нормальный случай.
      setDuplicate(null);
    }
  }

  function accept(raw: string) {
    const code = normalizeScannedBarcode(raw);
    onChange(code);
    void check(code);
  }

  return (
    <div className="flex flex-col gap-2">
      <Input
        ref={ref}
        label={t('barcode')}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setDuplicate(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            // Enter приходит от USB-сканера после кода. Форму он отправлять
            // не должен — только перевести курсор к названию.
            event.preventDefault();
            accept(event.currentTarget.value);
            onComplete();
          }
        }}
        onBlur={(event) => void check(event.target.value)}
        inputMode="numeric"
        autoComplete="off"
        className="nums pr-14"
        autoFocus={autoFocus}
        hint={hint}
        trailing={
          <button
            type="button"
            onClick={() => {
              primeScanSound();
              setScannerOpen(true);
            }}
            aria-label={t('scanBarcode')}
            title={t('scanBarcode')}
            className={cn(
              'pointer-events-auto flex size-9 cursor-pointer items-center justify-center rounded-md',
              'text-brand-text transition-colors hover:bg-brand-soft',
            )}
          >
            <Camera className="size-5" />
          </button>
        }
      />

      {duplicate && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-2xl bg-warning-soft px-3 py-2.5 text-warning"
        >
          <AlertTriangle className="size-5 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1 text-sm font-semibold">
            {t('productExists')}: {pickName(duplicate)}
          </p>
          <Button variant="secondary" size="sm" onClick={() => onOpenExisting(duplicate)}>
            {existingLabel ?? t('openProduct')}
          </Button>
        </div>
      )}

      <Dialog open={scannerOpen} onOpenChange={setScannerOpen} title={t('scanBarcode')} size="sm">
        {scannerOpen && (
          <Suspense fallback={<div className="h-72 rounded-xl bg-black" />}>
            <CameraScanner
              className="h-72"
              onDetected={(code) => accept(code)}
              onDone={() => {
                setScannerOpen(false);
                // Закрываясь, окно сканера возвращает фокус на кнопку камеры
                // и перебило бы переход к названию. Переходим, когда оно уже
                // закрылось.
                window.setTimeout(onComplete, 80);
              }}
            />
          </Suspense>
        )}
      </Dialog>
    </div>
  );
});
