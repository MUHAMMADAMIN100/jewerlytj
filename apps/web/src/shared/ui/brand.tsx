import { useId } from 'react';

/**
 * Фирменный знак jewelry.tj: золотой бриллиант в тёмной плашке с тонкой
 * рамкой.
 *
 * Знак — геометрия, а не текст: во вкладке браузера и в иконке телефона
 * веб-шрифта нет. Так знак одинаков везде — в меню, на экране входа и в
 * иконках, которые scripts/build-icons.mjs собирает из этих же контуров.
 *
 * Золото — градиент, а не плоский цвет: так знак читается «металлом» и в
 * тёмной, и в светлой теме.
 */

/** Силуэт бриллианта в квадрате 64×64, середина — (32, 32). */
const GEM_OUTLINE = 'M22.4 16.8L41.6 16.8L48 26.4L32 47.2L16 26.4Z';

/** Грани бриллианта: площадка, рундист и линии к нижней точке. */
const GEM_FACETS = 'M16 26.4L48 26.4M30.4 16.8L25.6 26.4L32 47.2L38.4 26.4L33.6 16.8';

/** Цвет граней — цвет плашки: грани читаются прорезями в золоте. */
const PLATE = '#0b1222';

function GoldGradient({ id }: { id: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stopColor="#f3d48a" />
      <stop offset="45%" stopColor="#e1b761" />
      <stop offset="100%" stopColor="#b98232" />
    </linearGradient>
  );
}

function Gem({ fill }: { fill: string }) {
  return (
    <>
      <path d={GEM_OUTLINE} fill={fill} />
      <path
        d={GEM_FACETS}
        fill="none"
        stroke={PLATE}
        strokeWidth="1.3"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </>
  );
}

/** Знак без подписи — для боковой панели и иконки приложения. */
export function BrandMark({ className, title = 'jewelry.tj' }: { className?: string; title?: string }) {
  const gradientId = useId();
  const gold = `url(#${gradientId})`;

  return (
    <svg viewBox="0 0 64 64" role="img" aria-label={title} className={className}>
      <defs>
        <GoldGradient id={gradientId} />
      </defs>
      <rect x="1" y="1" width="62" height="62" rx="15" fill={PLATE} />
      <rect
        x="4.5"
        y="4.5"
        width="55"
        height="55"
        rx="12"
        fill="none"
        stroke={gold}
        strokeWidth="1.2"
        opacity="0.8"
      />
      <Gem fill={gold} />
    </svg>
  );
}

/**
 * Полный логотип для экрана входа: бриллиант и надпись JEWELRY.TJ в золотой
 * рамке, как на вывеске.
 *
 * Надпись — живой текст шрифтом интерфейса: он уже загружен приложением и
 * остаётся чётким при любом масштабе.
 */
export function BrandLogo({ className }: { className?: string }) {
  const gradientId = useId();
  const gold = `url(#${gradientId})`;

  return (
    <svg viewBox="0 0 200 150" role="img" aria-label="jewelry.tj" className={className}>
      <defs>
        <GoldGradient id={gradientId} />
      </defs>

      {/* Рамка с двойной линией, как на вывеске. */}
      <rect
        x="2"
        y="2"
        width="196"
        height="146"
        rx="10"
        fill={PLATE}
        stroke={gold}
        strokeWidth="2"
      />
      <rect
        x="8"
        y="8"
        width="184"
        height="134"
        rx="6"
        fill="none"
        stroke={gold}
        strokeWidth="0.8"
        opacity="0.7"
      />

      {/* Бриллиант знака в полтора раза крупнее; вместе с надписью он стоит
          посередине рамки. */}
      <g transform="translate(100 56) scale(1.5) translate(-32 -32)">
        <Gem fill={gold} />
      </g>

      {/* Разрядка добавляет пробел и после последней буквы, поэтому середина
          надписи сдвинута на половину разрядки. */}
      <text
        x="101.6"
        y="109"
        textAnchor="middle"
        fill={gold}
        style={{ fontFamily: 'var(--font-logo)', fontWeight: 600, fontSize: 16, letterSpacing: 3.2 }}
      >
        JEWELRY.TJ
      </text>

      <line x1="66" y1="124" x2="93" y2="124" stroke={gold} strokeWidth="0.8" />
      <path d="M100 120.5L103.5 124L100 127.5L96.5 124Z" fill={gold} />
      <line x1="107" y1="124" x2="134" y2="124" stroke={gold} strokeWidth="0.8" />
    </svg>
  );
}
