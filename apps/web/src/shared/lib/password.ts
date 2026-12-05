/**
 * Требования к паролю сотрудника.
 *
 * Пароль длиннее минимума, который принимает сервер: за учётной записью
 * выручка и закупочные цены, а подбор по словарю ограничением частоты
 * запросов не останавливается — он останавливается только тем, что пароля
 * нет в словаре.
 */

export const PASSWORD_MIN_LENGTH = 8;

/** Самые частые пароли и очевидные клавиатурные последовательности. */
const COMMON = [
  '12345678',
  '123456789',
  '87654321',
  'password',
  'qwertyui',
  'qwerty123',
  '11111111',
  'admin123',
  'parol123',
];

export type PasswordProblem = 'short' | 'simple';

export function checkPassword(password: string, login: string): PasswordProblem | null {
  if (password.length < PASSWORD_MIN_LENGTH) return 'short';
  if (COMMON.includes(password.toLowerCase())) return 'simple';
  // Пароль, построенный из логина, угадывается с первой попытки.
  const name = login.trim().toLowerCase();
  if (name.length >= 3 && password.toLowerCase().includes(name)) return 'simple';
  return null;
}
