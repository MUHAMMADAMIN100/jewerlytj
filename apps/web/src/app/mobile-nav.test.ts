import { describe, expect, it } from 'vitest';
import { splitMobileNav } from './mobile-nav';

/** Разделы в порядке бокового меню, как в AppLayout. */
const OWNER = [
  '/',
  '/products',
  '/out-of-stock',
  '/sales',
  '/debts',
  '/purchases',
  '/expenses',
  '/reports',
  '/orders',
  '/settings',
];
const CASHIER = [
  '/',
  '/products',
  '/out-of-stock',
  '/sales',
  '/debts',
  '/purchases',
  '/expenses',
  '/orders',
];

const split = (paths: string[]) => {
  const { tabs, more } = splitMobileNav(paths.map((to) => ({ to })));
  return { tabs: tabs.map((item) => item.to), more: more.map((item) => item.to) };
};

describe('нижняя панель телефона', () => {
  it('у владельца — Товары, Продажи, Касса, Заказы, остальное под «Ещё»', () => {
    expect(split(OWNER)).toEqual({
      tabs: ['/products', '/sales', '/', '/orders'],
      more: ['/out-of-stock', '/debts', '/purchases', '/expenses', '/reports', '/settings'],
    });
  });

  it('у кассира под «Ещё» — Нет в наличии, Долги, Приход и Расход', () => {
    expect(split(CASHIER)).toEqual({
      tabs: ['/products', '/sales', '/', '/orders'],
      more: ['/out-of-stock', '/debts', '/purchases', '/expenses'],
    });
  });

  it('единственный лишний раздел встаёт пятой вкладкой, «Ещё» не нужно', () => {
    expect(split(['/', '/products', '/sales', '/debts', '/orders'])).toEqual({
      tabs: ['/products', '/sales', '/', '/orders', '/debts'],
      more: [],
    });
  });

  it('недоступный роли раздел просто пропускается', () => {
    expect(split(['/', '/products', '/debts', '/reports'])).toEqual({
      tabs: ['/products', '/'],
      more: ['/debts', '/reports'],
    });
  });
});
