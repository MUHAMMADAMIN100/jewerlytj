import { describe, expect, it } from 'vitest';
import {
  BarcodeError,
  calculateEan13CheckDigit,
  generateInternalBarcode,
  isInternalBarcode,
  isValidEan13,
  normalizeScannedBarcode,
} from './barcode.js';

describe('calculateEan13CheckDigit', () => {
  it('считает контрольную цифру известных кодов', () => {
    expect(calculateEan13CheckDigit('978014300723')).toBe(4);
    expect(calculateEan13CheckDigit('540090893441')).toBe(7);
  });

  it('требует ровно двенадцать цифр', () => {
    expect(() => calculateEan13CheckDigit('123')).toThrow(BarcodeError);
    expect(() => calculateEan13CheckDigit('12345678901a')).toThrow(BarcodeError);
  });
});

describe('isValidEan13', () => {
  it('принимает корректный код', () => {
    expect(isValidEan13('9780143007234')).toBe(true);
  });

  it('отвергает код с испорченной контрольной цифрой', () => {
    expect(isValidEan13('9780143007235')).toBe(false);
  });

  it('отвергает всё, что не тринадцать цифр', () => {
    expect(isValidEan13('978014300723')).toBe(false);
    expect(isValidEan13('')).toBe(false);
    expect(isValidEan13('abcdefghijklm')).toBe(false);
  });
});

describe('generateInternalBarcode', () => {
  it('выдаёт валидный EAN-13', () => {
    const barcode = generateInternalBarcode(1);
    expect(barcode).toHaveLength(13);
    expect(isValidEan13(barcode)).toBe(true);
  });

  it('всегда начинается с внутреннего префикса', () => {
    for (const sequence of [0, 1, 42, 999_999_999]) {
      expect(generateInternalBarcode(sequence).startsWith('200')).toBe(true);
    }
  });

  it('не повторяется на разных номерах', () => {
    const codes = new Set(
      Array.from({ length: 500 }, (_, index) => generateInternalBarcode(index)),
    );
    expect(codes.size).toBe(500);
  });

  it('отвергает номер за пределами диапазона', () => {
    expect(() => generateInternalBarcode(-1)).toThrow(BarcodeError);
    expect(() => generateInternalBarcode(1_000_000_000)).toThrow(BarcodeError);
  });
});

describe('isInternalBarcode', () => {
  it('отличает наш код от заводского', () => {
    expect(isInternalBarcode(generateInternalBarcode(7))).toBe(true);
    expect(isInternalBarcode('9780143007234')).toBe(false);
  });
});

describe('normalizeScannedBarcode', () => {
  it('срезает мусор, который добавляет сканер', () => {
    expect(normalizeScannedBarcode('  9780143007234\r\n')).toBe('9780143007234');
  });

  it('приводит UPC-A к виду EAN-13', () => {
    // UPC-A 036000291452 это EAN-13 0036000291452.
    expect(normalizeScannedBarcode('036000291452')).toBe('0036000291452');
  });

  it('оставляет двенадцать цифр как есть, если это не валидный UPC-A', () => {
    // У 123456789013 контрольная цифра не сходится, дописывать ноль нельзя.
    expect(normalizeScannedBarcode('123456789013')).toBe('123456789013');
  });
});
