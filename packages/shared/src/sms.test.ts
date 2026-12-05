import { describe, expect, it } from 'vitest';
import { buildSmsReceiptText, buildSmsTestText, formatTjPhone, normalizeTjPhone } from './sms.js';

describe('normalizeTjPhone', () => {
  it('девять цифр без кода страны', () => {
    expect(normalizeTjPhone('90 123 45 67')).toBe('+992901234567');
    expect(normalizeTjPhone('901234567')).toBe('+992901234567');
  });

  it('двенадцать цифр с кодом, как бы их ни записали', () => {
    expect(normalizeTjPhone('+992 90 123 45 67')).toBe('+992901234567');
    expect(normalizeTjPhone('992-90-123-45-67')).toBe('+992901234567');
    expect(normalizeTjPhone('(992) 901234567')).toBe('+992901234567');
  });

  it('короткий, длинный и чужой номер не подходят', () => {
    expect(normalizeTjPhone('')).toBeNull();
    expect(normalizeTjPhone('90 123 45')).toBeNull();
    expect(normalizeTjPhone('+7 912 345 67 89')).toBeNull();
    expect(normalizeTjPhone('+992 90 123 45 678')).toBeNull();
  });
});

describe('formatTjPhone', () => {
  it('разбивает номер как читают вслух', () => {
    expect(formatTjPhone('+992901234567')).toBe('+992 90 123 45 67');
  });

  it('чужой формат оставляет как есть', () => {
    expect(formatTjPhone('12345')).toBe('12345');
  });
});

describe('buildSmsReceiptText', () => {
  it('по-русски: номер, сумма и спасибо', () => {
    expect(buildSmsReceiptText({ storeName: '24', number: 341, total: 30_000, lang: 'ru' })).toBe(
      'Магазин 24: чек №341 на 300.00 с. Спасибо за покупку!',
    );
  });

  it('по-таджикски', () => {
    expect(buildSmsReceiptText({ storeName: '24', number: 341, total: 30_000, lang: 'tj' })).toBe(
      'Мағозаи 24: чеки №341 ба маблағи 300.00 с. Ташаккур барои харид!',
    );
  });

  it('разряды разделены обычным пробелом', () => {
    const text = buildSmsReceiptText({ storeName: '24', number: 7, total: 5_000_000, lang: 'ru' });
    expect(text).toContain('50 000.00 с.');
    expect(/[  ]/.test(text)).toBe(false);
  });

  it('обычный чек помещается в одну смс', () => {
    const ru = buildSmsReceiptText({ storeName: '24', number: 1234, total: 99_900, lang: 'ru' });
    const tj = buildSmsReceiptText({ storeName: '24', number: 1234, total: 99_900, lang: 'tj' });
    expect(ru.length).toBeLessThanOrEqual(70);
    expect(tj.length).toBeLessThanOrEqual(70);
  });

  it('не повторяет слово «Магазин»', () => {
    expect(
      buildSmsReceiptText({ storeName: 'Магазин часов', number: 5, total: 100, lang: 'ru' }),
    ).toBe('Магазин часов: чек №5 на 1.00 с. Спасибо за покупку!');
  });

  it('пустое название заменяется на «jewelry.tj»', () => {
    expect(buildSmsTestText('  ', 'ru')).toBe('Магазин jewelry.tj: проверка смс-чеков. Всё работает!');
  });
});
