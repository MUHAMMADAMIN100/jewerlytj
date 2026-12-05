import type { ProductPhotoInput } from '@chrono/shared';
import { blobToBase64, resizeToJpeg } from '@/shared/lib/image';
import { MODEL_ID, embedImage, encodeVector } from '@/features/recognition/engine';

/** Сколько фото бывает у товара: больше ракурсов распознаванию не помогает. */
export const MAX_PHOTOS = 3;

/** Фото, готовое к отправке, и превью для экрана. */
export interface PreparedPhoto extends ProductPhotoInput {
  preview: string;
}

/**
 * Уменьшает снимок, делает копию для списков и считает отпечаток для
 * распознавания. Если модель не загрузилась (нет сети при первом запуске),
 * фото всё равно сохранится — отпечаток досчитает касса при распознавании.
 */
export async function preparePhoto(file: Blob): Promise<PreparedPhoto> {
  const full = await resizeToJpeg(file, 1024, 0.85);
  const thumb = await resizeToJpeg(full, 320, 0.8);

  let embedding: string | null = null;
  try {
    embedding = encodeVector(await embedImage(full));
  } catch {
    embedding = null;
  }

  return {
    data: await blobToBase64(full),
    thumb: await blobToBase64(thumb),
    ...(embedding ? { embedding, embeddingModel: MODEL_ID } : {}),
    preview: URL.createObjectURL(thumb),
  };
}

/** Тело запроса без превью — оно нужно только экрану. */
export function toUpload({ preview: _preview, ...photo }: PreparedPhoto): ProductPhotoInput {
  return photo;
}
