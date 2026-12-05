import type { Language } from '@chrono/shared';

/**
 * Число со словом в нужной форме: «1 чек», «3 чека», «12 чеков».
 *
 * Русские формы — для одного, для двух–четырёх и для пяти и больше (с 11–14
 * в «многих»). В таджикском существительное после числа не меняется, поэтому
 * берётся одна форма.
 */
export function countLabel(
  count: number,
  language: Language,
  forms: { ru: [one: string, few: string, many: string]; tj: string },
): string {
  if (language !== 'ru') return `${count} ${forms.tj}`;
  const last = count % 10;
  const lastTwo = count % 100;
  const [one, few, many] = forms.ru;
  const word =
    last === 1 && lastTwo !== 11
      ? one
      : last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)
        ? few
        : many;
  return `${count} ${word}`;
}
