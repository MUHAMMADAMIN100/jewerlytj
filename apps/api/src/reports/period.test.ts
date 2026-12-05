import { describe, expect, it } from 'vitest';
import { resolvePeriod, TZ_OFFSET_MINUTES } from './period';

describe('resolvePeriod', () => {
  it('начинает сутки в местную полночь, а не в полночь UTC', () => {
    const { start } = resolvePeriod('2026-09-19', '2026-09-19');
    // Полночь 19 сентября в Душанбе — это 19:00 18 сентября по UTC.
    expect(start.toISOString()).toBe('2026-09-18T19:00:00.000Z');
  });

  it('включает последний день целиком', () => {
    const { end } = resolvePeriod('2026-09-19', '2026-09-19');
    // Граница — местная полночь следующего дня.
    expect(end.toISOString()).toBe('2026-09-19T19:00:00.000Z');
  });

  it('продажа в 23:59 по местному времени попадает в отчёт своего дня', () => {
    const { start, end } = resolvePeriod('2026-09-19', '2026-09-19');
    const lateSale = new Date('2026-09-19T18:59:30.000Z'); // 23:59:30 в Душанбе

    expect(lateSale >= start).toBe(true);
    expect(lateSale < end).toBe(true);
  });

  it('продажа в 00:01 следующего дня в отчёт не попадает', () => {
    const { end } = resolvePeriod('2026-09-19', '2026-09-19');
    const nextDay = new Date('2026-09-19T19:01:00.000Z'); // 00:01 двадцатого

    expect(nextDay >= end).toBe(true);
  });

  it('охватывает ровно столько суток, сколько задано', () => {
    const { start, end } = resolvePeriod('2026-09-01', '2026-09-07');
    const days = (end.getTime() - start.getTime()) / 86_400_000;
    expect(days).toBe(7);
  });

  it('смещение соответствует таджикскому времени', () => {
    expect(TZ_OFFSET_MINUTES).toBe(300);
  });
});
