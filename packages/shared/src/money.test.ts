import { describe, expect, it } from 'vitest';
import {
  MoneyError,
  distributeDiscount,
  divideRounded,
  formatMoney,
  parseMoney,
  percentOf,
  recalculateAverageCost,
  somoniToDiram,
} from './money.js';

describe('divideRounded', () => {
  it('округляет половину от нуля в обе стороны одинаково', () => {
    expect(divideRounded(5, 2)).toBe(3);
    expect(divideRounded(-5, 2)).toBe(-3);
  });

  it('не создаёт дробей', () => {
    expect(Number.isInteger(divideRounded(100, 3))).toBe(true);
  });

  it('отказывается делить на ноль', () => {
    expect(() => divideRounded(1, 0)).toThrow(MoneyError);
  });
});

describe('parseMoney', () => {
  it('принимает и точку, и запятую', () => {
    expect(parseMoney('149.50')).toBe(14950);
    expect(parseMoney('149,50')).toBe(14950);
  });

  it('терпит пробелы и символ валюты', () => {
    expect(parseMoney(' 1 200,05 с. ')).toBe(120005);
  });

  it('понимает целые суммы', () => {
    expect(parseMoney('150')).toBe(15000);
  });

  it('возвращает null на мусоре', () => {
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('.')).toBeNull();
    expect(parseMoney('1.2.3')).toBeNull();
  });

  it('отсекает суммы за пределами допустимого', () => {
    expect(parseMoney('99999999999')).toBeNull();
  });
});

describe('formatMoney', () => {
  it('показывает дирамы двумя знаками', () => {
    expect(formatMoney(14950)).toBe('149.50');
    expect(formatMoney(14905)).toBe('149.05');
    expect(formatMoney(0)).toBe('0.00');
  });

  it('группирует тысячи', () => {
    expect(formatMoney(123456789)).toBe('1 234 567.89');
  });

  it('добавляет валюту по требованию', () => {
    expect(formatMoney(15000, { withCurrency: true })).toBe('150.00 с.');
  });

  it('помечает отрицательные суммы минусом', () => {
    expect(formatMoney(-500)).toBe('−5.00');
  });
});

describe('percentOf', () => {
  it('считает проценты в сотых долях', () => {
    expect(percentOf(10000, 1000)).toBe(1000);
    expect(percentOf(10000, 1250)).toBe(1250);
  });

  it('округляет дробный результат', () => {
    expect(percentOf(333, 1000)).toBe(33);
  });

  it('не принимает процент больше ста', () => {
    expect(() => percentOf(100, 10_001)).toThrow(MoneyError);
  });
});

describe('distributeDiscount', () => {
  it('раздаёт скидку пропорционально стоимости позиций', () => {
    const shares = distributeDiscount([10000, 10000], 1000);
    expect(shares).toEqual([500, 500]);
  });

  it('сохраняет точную сумму скидки при неделимом остатке', () => {
    const shares = distributeDiscount([1000, 1000, 1000], 100);
    expect(shares.reduce((sum, value) => sum + value, 0)).toBe(100);
  });

  it('не выдаёт позиции скидку больше её стоимости', () => {
    const lines = [1, 1, 100000];
    const shares = distributeDiscount(lines, 50000);
    shares.forEach((share, index) => {
      expect(share).toBeLessThanOrEqual(lines[index]!);
      expect(share).toBeGreaterThanOrEqual(0);
    });
    expect(shares.reduce((sum, value) => sum + value, 0)).toBe(50000);
  });

  it('отдаёт нули, когда скидки нет', () => {
    expect(distributeDiscount([100, 200], 0)).toEqual([0, 0]);
  });

  it('не позволяет скидке превысить чек', () => {
    expect(() => distributeDiscount([100], 101)).toThrow(MoneyError);
  });

  it('точно раскладывает скидку на многих позициях', () => {
    const lines = Array.from({ length: 37 }, (_, index) => (index + 1) * 137);
    const discount = 9999;
    const shares = distributeDiscount(lines, discount);
    expect(shares.reduce((sum, value) => sum + value, 0)).toBe(discount);
  });
});

describe('recalculateAverageCost', () => {
  it('усредняет старую и новую закупку по количеству', () => {
    // 10 штук по 100 и 10 штук по 200 дают среднюю 150.
    expect(recalculateAverageCost(10, 10000, 10, 20000)).toBe(15000);
  });

  it('на пустом складе берёт цену поставки', () => {
    expect(recalculateAverageCost(0, 0, 5, 12345)).toBe(12345);
  });

  it('не тянет себестоимость в минус при отрицательном остатке', () => {
    expect(recalculateAverageCost(-5, 10000, 10, 20000)).toBe(20000);
  });

  it('требует положительного количества прихода', () => {
    expect(() => recalculateAverageCost(1, 100, 0, 100)).toThrow(MoneyError);
  });
});

describe('somoniToDiram', () => {
  it('переводит дробные сомони без потери копеек', () => {
    expect(somoniToDiram(149.5)).toBe(14950);
    expect(somoniToDiram(0.01)).toBe(1);
    // 8.7 в двоичной дроби даёт 869.9999..., поэтому проверяем явно.
    expect(somoniToDiram(8.7)).toBe(870);
  });
});
