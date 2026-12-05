import { describe, expect, it } from 'vitest';
import { coverPhotoId } from './sale-mappers';

const item = (unitPrice: number, photoId?: string) => ({
  unitPrice,
  product: { photos: photoId ? [{ id: photoId }] : [] },
});

describe('coverPhotoId — фото для строки чека', () => {
  it('берёт самый дорогой товар, а не первый в чеке', () => {
    expect(coverPhotoId([item(500, 'battery'), item(120_000, 'watch'), item(8_000, 'strap')])).toBe(
      'watch',
    );
  });

  it('без фото у самого дорогого — следующий по цене с фото', () => {
    expect(coverPhotoId([item(500, 'battery'), item(120_000), item(8_000, 'strap')])).toBe('strap');
  });

  it('у товаров одной цены — тот, что раньше в чеке', () => {
    expect(coverPhotoId([item(1_000, 'first'), item(1_000, 'second')])).toBe('first');
  });

  it('фото нет ни у одного — null, остаётся значок чека', () => {
    expect(coverPhotoId([item(1_000), item(2_000)])).toBeNull();
    expect(coverPhotoId([])).toBeNull();
  });
});
