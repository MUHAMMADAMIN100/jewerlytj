import { cn } from '@/shared/lib/cn';
import alif from './logos/alif.png';
import dc from './logos/dc.png';
import eskhata from './logos/eskhata.png';

/**
 * Логотипы банков, которые касса узнаёт по названию способа оплаты.
 *
 * Владелец называет банк как хочет — «Alif», «Карта DC», «Эсхата», — и
 * логотип подбирается по слову в названии. Ничего настраивать не нужно;
 * банк с незнакомым названием показывается просто текстом.
 */
export type BankLogoKey = 'alif' | 'dc' | 'eskhata';

const LOGOS: Record<BankLogoKey, string> = { alif, dc, eskhata };

/** Слова названия: буквы и цифры любого алфавита, в нижнем регистре. */
function words(name: string): string[] {
  return name.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function bankLogoKey(name: string | null | undefined): BankLogoKey | null {
  if (!name) return null;
  const tokens = words(name);
  const has = (...variants: string[]) =>
    tokens.some((token) => variants.some((variant) => token.startsWith(variant)));
  const exact = (...variants: string[]) => tokens.some((token) => variants.includes(token));

  if (has('alif', 'алиф')) return 'alif';
  if (has('eskhata', 'эсхата')) return 'eskhata';
  // DC — Душанбе Сити: и аббревиатура, и полное имя, слитно или раздельно.
  if (
    exact('dc', 'дс', 'dushanbecity', 'душанбесити') ||
    (exact('dushanbe', 'душанбе') && exact('city', 'сити'))
  ) {
    return 'dc';
  }
  return null;
}

/** Круглый логотип банка рядом с названием; для незнакомого банка — ничего. */
export function BankLogo({
  name,
  className,
}: {
  name: string | null | undefined;
  className?: string;
}) {
  const key = bankLogoKey(name);
  if (!key) return null;
  // Название стоит рядом текстом, поэтому картинка для читалок пустая: иначе
  // кнопка называлась бы «Alif Alif».
  return (
    <img
      src={LOGOS[key]}
      alt=""
      aria-hidden
      data-bank-logo={key}
      className={cn('size-6 shrink-0 rounded-full', className)}
    />
  );
}
