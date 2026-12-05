/** Отпечаток одного фото товара. */
export interface PhotoVector {
  productId: string;
  photoId: string;
  vector: Float32Array;
}

export interface ProductScore {
  productId: string;
  /** Фото товара, больше всего похожее на снимок, — его и видит кассир. */
  photoId: string;
  /** Сходство этого фото со снимком, от −1 до 1. */
  score: number;
}

/**
 * Товары, похожие на снимок, — самый похожий первым.
 *
 * У товара бывает до трёх фото с разных сторон; засчитывается лучшее: снимок
 * с кассы совпадает обычно с одним ракурсом, а не со всеми сразу. Векторы
 * единичной длины, поэтому сходство — скалярное произведение.
 */
export function rankProducts(
  query: Float32Array,
  photos: PhotoVector[],
  limit = 3,
): ProductScore[] {
  const best = new Map<string, ProductScore>();
  for (const photo of photos) {
    if (photo.vector.length !== query.length) continue;
    let score = 0;
    for (let index = 0; index < query.length; index += 1) {
      score += query[index]! * photo.vector[index]!;
    }
    const current = best.get(photo.productId);
    if (!current || score > current.score) {
      best.set(photo.productId, { productId: photo.productId, photoId: photo.photoId, score });
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * Ниже этого сходства лучший вариант кассиру подаётся с оговоркой
 * «ИИ не уверен». Порог подобран на фото часов: разные снимки одних часов
 * почти всегда выше, чужие часы — обычно ниже.
 */
export const UNSURE_BELOW = 0.45;

/**
 * Насколько лучший товар должен опередить второй, чтобы выделить его как
 * «Скорее всего». Часы одной формы, но разного цвета модель видит почти
 * одинаковыми: чёрный F-91W и серебристый A158 похожи на 0,92. При таком
 * близком счёте честнее попросить кассира сверить варианты.
 */
export const CONFIDENT_LEAD = 0.05;

/** Уверен ли ИИ в первом варианте. Сходства — по убыванию, как от rankProducts. */
export function isConfident(scores: number[]): boolean {
  const [best, second] = scores;
  if (best === undefined || best < UNSURE_BELOW) return false;
  return second === undefined || best - second >= CONFIDENT_LEAD;
}
