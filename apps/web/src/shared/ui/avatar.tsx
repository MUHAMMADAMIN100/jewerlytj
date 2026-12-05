import { cn } from '@/shared/lib/cn';

/**
 * Оттенки кружков — ювелирная палитра рядом с золотом бренда: золото, бронза,
 * бордо, слива, сапфир, бирюза, изумруд, графит. Подобраны вручную: случайный
 * угол давал болотные и грязно-жёлтые тона.
 */
const HUES = [85, 50, 15, 330, 260, 205, 160, 285];

function hueFor(key: string): number {
  let hash = 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) | 0;
  }
  return HUES[Math.abs(hash) % HUES.length]!;
}

/**
 * Цветной кружок с первой буквой названия.
 *
 * Цвет берётся от категории: товары одной категории одного цвета, и кассир
 * находит «Casio» или «ремешки» в длинном списке по цвету, не читая.
 */
export function Avatar({
  name,
  colorKey,
  className,
}: {
  name: string;
  /** От чего брать цвет. По умолчанию — от названия. */
  colorKey?: string | null;
  className?: string;
}) {
  const letter = name.trim().charAt(0).toUpperCase() || '·';

  return (
    <span
      aria-hidden
      className={cn(
        'avatar-tint flex size-11 shrink-0 items-center justify-center rounded-2xl',
        'text-lg font-bold',
        className,
      )}
      style={{ ['--hue' as string]: hueFor(colorKey || name) }}
    >
      {letter}
    </span>
  );
}
