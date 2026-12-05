import { describe, expect, it } from 'vitest';
import { bankLogoKey } from './bank-logo';

describe('логотип банка по названию', () => {
  it('узнаёт банки в любом написании', () => {
    expect(bankLogoKey('Alif')).toBe('alif');
    expect(bankLogoKey('алиф мобй')).toBe('alif');
    expect(bankLogoKey('Alif Bank')).toBe('alif');
    expect(bankLogoKey('Карта DC')).toBe('dc');
    expect(bankLogoKey('ДС')).toBe('dc');
    expect(bankLogoKey('Душанбе Сити')).toBe('dc');
    expect(bankLogoKey('DushanbeCity')).toBe('dc');
    expect(bankLogoKey('Эсхата')).toBe('eskhata');
    expect(bankLogoKey('Eskhata Bank')).toBe('eskhata');
  });

  it('чужие названия остаются без логотипа', () => {
    expect(bankLogoKey('Спитамен')).toBeNull();
    expect(bankLogoKey('Амонатбонк')).toBeNull();
    // «дс» внутри другого слова — не банк.
    expect(bankLogoKey('МДС')).toBeNull();
    expect(bankLogoKey('Душанбе')).toBeNull();
    expect(bankLogoKey('')).toBeNull();
    expect(bankLogoKey(null)).toBeNull();
  });
});
