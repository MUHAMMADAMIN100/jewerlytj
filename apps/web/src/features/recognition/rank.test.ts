import { describe, expect, it } from 'vitest';
import { decodeVector, encodeVector } from './engine';
import { isConfident, rankProducts } from './rank';

const unit = (...values: number[]) => {
  const norm = Math.hypot(...values);
  return new Float32Array(values.map((value) => value / norm));
};

describe('поиск похожих товаров', () => {
  it('самый похожий товар — первым', () => {
    const query = unit(1, 0, 0);
    const ranked = rankProducts(query, [
      { productId: 'ремешок', photoId: 'р1', vector: unit(0, 1, 0) },
      { productId: 'часы', photoId: 'ч1', vector: unit(0.9, 0.1, 0) },
      { productId: 'батарейка', photoId: 'б1', vector: unit(0.5, 0.5, 0) },
    ]);
    expect(ranked.map((row) => row.productId)).toEqual(['часы', 'батарейка', 'ремешок']);
  });

  it('у товара засчитывается лучшее из его фото и он не повторяется', () => {
    const query = unit(1, 0);
    const ranked = rankProducts(query, [
      { productId: 'часы', photoId: 'сбоку', vector: unit(0, 1) },
      { productId: 'часы', photoId: 'спереди', vector: unit(1, 0.05) },
      { productId: 'другие', photoId: 'д1', vector: unit(1, 1) },
    ]);
    expect(ranked).toHaveLength(2);
    expect(ranked[0]!.productId).toBe('часы');
    expect(ranked[0]!.score).toBeGreaterThan(0.99);
    // Кассиру показывается ракурс, совпавший со снимком.
    expect(ranked[0]!.photoId).toBe('спереди');
  });

  it('отпечатки другой длины (другой модели) не сравниваются', () => {
    const ranked = rankProducts(unit(1, 0, 0), [
      { productId: 'старое', photoId: 'с1', vector: unit(1, 0) },
    ]);
    expect(ranked).toEqual([]);
  });

  it('не больше трёх вариантов', () => {
    const photos = ['a', 'b', 'c', 'd', 'e'].map((productId, index) => ({
      productId,
      photoId: `${productId}1`,
      vector: unit(1, index),
    }));
    expect(rankProducts(unit(1, 0), photos)).toHaveLength(3);
  });

  it('отпечаток переживает base64 без потерь', () => {
    const vector = unit(0.1, -0.7, 0.3, 0.64);
    expect([...decodeVector(encodeVector(vector))]).toEqual([...vector]);
  });
});

describe('уверенность в первом варианте', () => {
  it('явный лидер — «скорее всего»', () => {
    expect(isConfident([0.86, 0.52, 0.4])).toBe(true);
    expect(isConfident([0.7])).toBe(true);
  });

  it('близкий счёт — просим сверить', () => {
    // Чёрные и серебристые часы одной формы модель различает плохо.
    expect(isConfident([0.92, 0.9, 0.5])).toBe(false);
  });

  it('слабое сходство — даже без соперников', () => {
    expect(isConfident([0.4])).toBe(false);
    expect(isConfident([])).toBe(false);
  });
});
