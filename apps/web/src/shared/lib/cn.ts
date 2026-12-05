import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Склеивает классы Tailwind, разрешая конфликты в пользу последнего.
 *
 * Без этого `className` от вызывающего кода не мог бы переопределить стиль
 * внутри компонента: два конфликтующих класса просто остались бы оба, и
 * побеждал бы тот, что стоит раньше в собранном CSS.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
