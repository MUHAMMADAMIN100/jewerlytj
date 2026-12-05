/**
 * Подготовка фото на устройстве: уменьшить и пережать в JPEG до отправки.
 *
 * Снимок телефона весит 3–8 МБ; серверу и распознаванию хватает 1024 px по
 * длинной стороне. Поворот берётся из EXIF — иначе вертикальный кадр с
 * телефона лёг бы на бок.
 */
export async function resizeToJpeg(source: Blob, maxSide: number, quality = 0.85): Promise<Blob> {
  const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Не удалось обработать фото');
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Не удалось обработать фото'))),
      'image/jpeg',
      quality,
    ),
  );
}

/** Содержимое файла в base64 без префикса «data:…,». */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('Не удалось прочитать фото'));
    reader.readAsDataURL(blob);
  });
}
