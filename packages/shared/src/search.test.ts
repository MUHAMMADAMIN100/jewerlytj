import { describe, expect, it } from 'vitest';
import { buildProductSearchText, normalizeForSearch } from './search.js';

describe('normalizeForSearch', () => {
  it('сворачивает регистр кириллицы', () => {
    expect(normalizeForSearch('Наушники')).toBe('наушники');
  });

  it('сворачивает регистр таджикских букв', () => {
    expect(normalizeForSearch('Ғилофи')).toBe('ғилофи');
    expect(normalizeForSearch('ҲАМРОҲ')).toBe('ҳамроҳ');
  });

  it('приводит ё к е', () => {
    expect(normalizeForSearch('Чёрный')).toBe('черный');
  });

  it('схлопывает пробелы', () => {
    expect(normalizeForSearch('  Чехол   iPhone  ')).toBe('чехол iphone');
  });

  it('сворачивает регистр латиницы', () => {
    expect(normalizeForSearch('iPhone 15 PRO')).toBe('iphone 15 pro');
  });
});

describe('buildProductSearchText', () => {
  it('объединяет все поля, по которым ищут товар', () => {
    const text = buildProductSearchText({
      nameRu: 'Чехол iPhone 15 чёрный',
      nameTj: 'Ғилофи iPhone 15 сиёҳ',
      sku: 'CASE-IP15-BLK',
      barcode: '2000000000015',
    });

    expect(text).toContain('чехол iphone 15 черный');
    expect(text).toContain('ғилофи');
    expect(text).toContain('case-ip15-blk');
    expect(text).toContain('2000000000015');
  });

  it('обходится без необязательных полей', () => {
    const text = buildProductSearchText({ nameRu: 'Кабель', nameTj: 'Сим', sku: null, barcode: null });
    expect(text).toBe('кабель сим');
  });

  it('находится по нормализованному запросу', () => {
    const text = buildProductSearchText({ nameRu: 'Наушники TWS белые', nameTj: 'Гӯшмонаки TWS сафед' });
    expect(text.includes(normalizeForSearch('НАУШНИКИ'))).toBe(true);
    expect(text.includes(normalizeForSearch('Гӯшмонаки'))).toBe(true);
  });
});
