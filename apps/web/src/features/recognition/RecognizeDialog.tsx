import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, ImageOff, Loader2, Search } from 'lucide-react';
import type { PhotoIndexEntry, ProductDto } from '@chrono/shared';
import { api, describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { resizeToJpeg } from '@/shared/lib/image';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { Badge, Button, Dialog, Money } from '@/shared/ui';
import { ProductThumb } from '@/entities/product/ProductThumb';
import { fetchPhotoIndex, photoUrl, saveEmbedding } from '@/entities/product/api';
import { MODEL_ID, decodeVector, embedImage, encodeVector, useModelState } from './engine';
import { isConfident, rankProducts, type PhotoVector } from './rank';

type Stage =
  | { kind: 'working'; step: 'model' | 'index' | 'search'; done?: number; total?: number }
  | { kind: 'results'; matches: Array<{ product: ProductDto; photoId: string; score: number }> }
  | { kind: 'no-photos' }
  /** message null — не загрузилась сама модель ИИ. */
  | { kind: 'error'; message: string | null };

/** Сохранённый отпечаток фото или null, если его нужно посчитать заново. */
function storedVector(entry: PhotoIndexEntry, length: number): Float32Array | null {
  if (!entry.embedding || entry.embeddingModel !== MODEL_ID) return null;
  try {
    const vector = decodeVector(entry.embedding);
    return vector.length === length ? vector : null;
  } catch {
    return null;
  }
}

/** Отпечаток по копии фото для списков — для фото, у которого его нет. */
async function embedStoredPhoto(photoId: string): Promise<Float32Array> {
  const response = await fetch(photoUrl(photoId));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const vector = await embedImage(await response.blob());
  // Сохранить не удалось — не беда: посчитаем снова в следующий раз.
  void saveEmbedding(photoId, encodeVector(vector), MODEL_ID).catch(() => undefined);
  return vector;
}

/**
 * Ищет на снимке товар каталога.
 *
 * Отпечатки фото товаров приходят с сервера. Фото без отпечатка (добавленное,
 * пока модель не загрузилась, или от прежней модели) касса досчитывает сама
 * и сохраняет — следующему распознаванию уже не придётся. Фото, которое не
 * удалось прочесть (его только что удалили), просто не участвует в поиске.
 */
async function recognize(photo: Blob, onStage: (stage: Stage) => void): Promise<Stage> {
  onStage({ kind: 'working', step: 'model' });
  const index = await fetchPhotoIndex();
  if (index.length === 0) return { kind: 'no-photos' };

  const query = await embedImage(await resizeToJpeg(photo, 1024, 0.85));

  const stored = index.map((entry) => storedVector(entry, query.length));
  const missing = stored.filter((vector) => vector === null).length;
  const vectors: PhotoVector[] = [];
  let done = 0;
  for (const [position, entry] of index.entries()) {
    let vector = stored[position] ?? null;
    if (!vector) {
      onStage({ kind: 'working', step: 'index', done, total: missing });
      vector = await embedStoredPhoto(entry.photoId).catch(() => null);
      done += 1;
    }
    if (vector) vectors.push({ productId: entry.productId, photoId: entry.photoId, vector });
  }

  onStage({ kind: 'working', step: 'search' });
  const ranked = rankProducts(query, vectors);
  if (ranked.length === 0) return { kind: 'no-photos' };
  // Товар мог уйти в архив, пока шёл поиск, — такой просто не показываем.
  const found = await Promise.allSettled(
    ranked.map(async (row) => ({
      product: await api.get<ProductDto>(`/products/${row.productId}`),
      photoId: row.photoId,
      score: row.score,
    })),
  );
  const matches = found.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
  if (matches.length === 0) throw (found[0] as PromiseRejectedResult).reason;
  return { kind: 'results', matches };
}

const footerButton = 'h-auto min-h-14 whitespace-normal py-2 text-center leading-tight';

export function RecognizeDialog({
  photo,
  onClose,
  onPick,
  onRetake,
}: {
  /** Снимок с камеры; null — окно закрыто. */
  photo: Blob | null;
  onClose: () => void;
  onPick: (product: ProductDto) => void;
  onRetake: () => void;
}) {
  const { t } = useTranslation();
  const model = useModelState();
  const [stage, setStage] = useState<Stage>({ kind: 'working', step: 'model' });
  const [preview, setPreview] = useState<string | null>(null);
  // Новый снимок отменяет результат прежнего, если тот ещё считался.
  const run = useRef(0);

  // Поиск зависит только от снимка. Функция перевода t здесь не нужна: она
  // новая на каждой отрисовке, и в зависимостях перезапускала бы поиск при
  // каждом движении процента загрузки — он бы так и не закончился.
  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    const current = (run.current += 1);
    setStage({ kind: 'working', step: 'model' });
    recognize(photo, (next) => current === run.current && setStage(next))
      .then((result) => current === run.current && setStage(result))
      .catch((error) => {
        if (current !== run.current) return;
        const modelFailed = useModelState.getState().status === 'error';
        setStage({ kind: 'error', message: modelFailed ? null : describeError(error) });
      });
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const unsure =
    stage.kind === 'results' && !isConfident(stage.matches.map((match) => match.score));

  return (
    <Dialog
      open={photo !== null}
      onOpenChange={(open) => !open && onClose()}
      title={t('recognizeTitle')}
      size="md"
      footer={
        // Длинная подпись (таджикская, крупный шрифт телефона) переносится на
        // вторую строку, а не вылезает за кнопку.
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" size="lg" block className={footerButton} onClick={onRetake}>
            <Camera />
            {t('retakePhoto')}
          </Button>
          <Button variant="secondary" size="lg" block className={footerButton} onClick={onClose}>
            <Search />
            {t('searchManually')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4" data-testid="recognize-dialog">
        {preview && (
          <img
            src={preview}
            alt=""
            aria-hidden
            className="mx-auto h-40 max-w-full rounded-2xl bg-bg-subtle object-contain"
          />
        )}

        {stage.kind === 'working' && (
          <div
            className="flex items-center justify-center gap-3 rounded-2xl border border-border-base bg-bg/70 px-4 py-5 text-sm font-semibold text-text-muted"
            role="status"
          >
            <Loader2 className="size-5 shrink-0 animate-spin" aria-hidden />
            {model.progress !== null
              ? `${t('aiLoading')}… ${model.progress}%`
              : stage.step === 'index'
                ? `${t('recognizeIndexing')} ${stage.done ?? 0}/${stage.total ?? 0}`
                : t('recognizeSearching')}
          </div>
        )}

        {stage.kind === 'no-photos' && (
          <p className="flex gap-3 rounded-2xl border border-border-base bg-bg/70 px-4 py-4 text-sm text-text">
            <ImageOff className="mt-0.5 size-5 shrink-0 text-text-muted" aria-hidden />
            {t('recognizeNoPhotos')}
          </p>
        )}

        {stage.kind === 'error' && (
          <p
            role="alert"
            className="flex gap-3 rounded-2xl bg-danger-soft px-4 py-4 text-sm font-semibold text-danger"
          >
            <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
            {stage.message ?? t('recognizeFailed')}
          </p>
        )}

        {stage.kind === 'results' && (
          <>
            {unsure && (
              <p className="flex items-center gap-2 text-sm font-semibold text-warning">
                <AlertTriangle className="size-4 shrink-0" aria-hidden />
                {t('recognizeUnsure')}
              </p>
            )}
            <ul className="flex flex-col gap-3">
              {stage.matches.map(({ product, photoId }, position) => {
                const outOfStock = product.stock <= 0;
                return (
                  <li key={product.id}>
                    <button
                      type="button"
                      disabled={outOfStock}
                      onClick={() => onPick(product)}
                      data-testid="recognize-match"
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-3 rounded-2xl border px-3 py-3 text-left transition-colors',
                        'disabled:cursor-not-allowed disabled:opacity-50',
                        position === 0 && !unsure
                          ? 'border-brand bg-brand-soft'
                          : 'border-border-base bg-surface hover:border-brand-2/45',
                      )}
                    >
                      {/* Фото, которое ближе всего к снимку: кассиру проще сверить. */}
                      <ProductThumb
                        photoId={photoId}
                        name={pickName(product)}
                        colorKey={product.categoryId}
                        className="size-16 rounded-xl"
                      />
                      <span className="min-w-0 flex-1">
                        {position === 0 && !unsure && (
                          <Badge tone="brand" className="mb-1">
                            {t('recognizeMostLikely')}
                          </Badge>
                        )}
                        {/* Две строки, а не обрезка: похожие модели часто
                            различаются только концом названия. */}
                        <span className="line-clamp-2 text-[15px] font-semibold leading-snug text-text">
                          {pickName(product)}
                        </span>
                        <span className="block text-xs text-text-muted">
                          {outOfStock
                            ? t('outOfStock')
                            : `${t('inStock')}: ${product.stock} ${t('pieces')}`}
                        </span>
                      </span>
                      <Money value={product.price} size="lg" className="shrink-0" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Dialog>
  );
}
