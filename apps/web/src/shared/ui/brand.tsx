import { useId } from 'react';
import { cn } from '@/shared/lib/cn';

/**
 * Фирменный знак jewelry.tj: бриллиант, нарисованный тонкими линиями
 * старого золота на светлой плашке слоновой кости.
 *
 * Знак — геометрия, а не текст: во вкладке браузера и в иконке телефона
 * веб-шрифта нет. Так знак одинаков везде — в меню, на экране входа и в
 * иконках, которые scripts/build-icons.mjs собирает из этих же контуров
 * и цветов.
 */

/** Силуэт бриллианта в квадрате 64×64, середина — (32, 32). */
const GEM_OUTLINE = 'M22.4 16.8L41.6 16.8L48 26.4L32 47.2L16 26.4Z';

/** Грани бриллианта: площадка, рундист и линии к нижней точке. */
const GEM_FACETS = 'M16 26.4L48 26.4M30.4 16.8L25.6 26.4L32 47.2L38.4 26.4L33.6 16.8';

/** Плашка — слоновая кость, чуть светлее фона приложения. */
const PLATE = '#fbf8f1';
/** Линии — от светлого шампанского к старому золоту. */
const GOLD_LIGHT = '#d9bb7c';
const GOLD_DEEP = '#a07a36';
/** Едва заметная заливка камня: объём без тяжести. */
const STONE_TOP = '#f4e8cc';
const STONE_BOTTOM = '#fdf9f0';

function Gradients({ gold, stone }: { gold: string; stone: string }) {
  return (
    <>
      <linearGradient id={gold} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor={GOLD_LIGHT} />
        <stop offset="100%" stopColor={GOLD_DEEP} />
      </linearGradient>
      <linearGradient id={stone} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={STONE_TOP} />
        <stop offset="100%" stopColor={STONE_BOTTOM} />
      </linearGradient>
    </>
  );
}

/**
 * Камень. С `draw` линии рисуются от начала до конца — так знак
 * «гравируется» на экране входа и в печати продажи.
 */
function Gem({
  gold,
  stone,
  strokeWidth = 1.5,
  draw = false,
}: {
  gold: string;
  stone: string;
  strokeWidth?: number;
  draw?: boolean;
}) {
  return (
    <>
      <path d={GEM_OUTLINE} fill={stone} />
      <path
        d={GEM_OUTLINE}
        fill="none"
        stroke={gold}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        pathLength={1}
        className={cn(draw && 'animate-draw')}
      />
      <path
        d={GEM_FACETS}
        fill="none"
        stroke={gold}
        strokeWidth={strokeWidth * 0.8}
        strokeLinejoin="round"
        strokeLinecap="round"
        pathLength={1}
        className={cn(draw && 'animate-draw')}
        style={draw ? { animationDelay: '0.35s' } : undefined}
      />
    </>
  );
}

/** Знак без подписи — для боковой панели и иконки приложения. */
export function BrandMark({ className, title = 'jewelry.tj' }: { className?: string; title?: string }) {
  const id = useId();
  const gold = `${id}-gold`;
  const stone = `${id}-stone`;

  return (
    <svg viewBox="0 0 64 64" role="img" aria-label={title} className={className}>
      <defs>
        <Gradients gold={gold} stone={stone} />
      </defs>
      <rect x="1" y="1" width="62" height="62" rx="16" fill={PLATE} />
      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="15.5"
        fill="none"
        stroke={`url(#${gold})`}
        strokeWidth="1"
        opacity="0.55"
      />
      <Gem gold={`url(#${gold})`} stone={`url(#${stone})`} strokeWidth={1.7} />
    </svg>
  );
}

/**
 * Камень без плашки — для печати продажи и пустых состояний. С `draw`
 * линии рисуются заново при каждом появлении.
 */
export function GemGlyph({
  className,
  draw = false,
  strokeWidth = 1.2,
}: {
  className?: string;
  draw?: boolean;
  strokeWidth?: number;
}) {
  const id = useId();
  const gold = `${id}-gold`;
  const stone = `${id}-stone`;

  return (
    <svg viewBox="12 12 40 40" aria-hidden className={className}>
      <defs>
        <Gradients gold={gold} stone={stone} />
      </defs>
      <Gem gold={`url(#${gold})`} stone={`url(#${stone})`} strokeWidth={strokeWidth} draw={draw} />
    </svg>
  );
}

/**
 * Полный логотип для экрана входа: камень и надпись JEWELRY.TJ антиквой
 * с разрядкой, под ней — тонкая линия с маленьким ромбом, как гравировка
 * на коробочке.
 *
 * Надпись — живой текст шрифтом витрины: он уже загружен приложением и
 * остаётся чётким при любом масштабе.
 */
export function BrandLogo({ className, draw = false }: { className?: string; draw?: boolean }) {
  const id = useId();
  const gold = `${id}-gold`;
  const stone = `${id}-stone`;

  return (
    <svg viewBox="0 0 220 132" role="img" aria-label="jewelry.tj" className={className}>
      <defs>
        <Gradients gold={gold} stone={stone} />
      </defs>

      {/* Камень вдвое крупнее, чем в знаке меню: линии остаются тонкими. */}
      <g transform="translate(110 40) scale(1.9) translate(-32 -32)">
        <Gem gold={`url(#${gold})`} stone={`url(#${stone})`} strokeWidth={0.75} draw={draw} />
      </g>

      {/* Разрядка добавляет пробел и после последней буквы, поэтому середина
          надписи сдвинута на половину разрядки. */}
      <text
        x="112.6"
        y="104"
        textAnchor="middle"
        fill="#2c2722"
        style={{ fontFamily: 'var(--font-logo)', fontWeight: 500, fontSize: 19, letterSpacing: 5.2 }}
      >
        JEWELRY.TJ
      </text>

      <line x1="72" y1="120" x2="102" y2="120" stroke={`url(#${gold})`} strokeWidth="0.8" />
      <path d="M110 116.5L113.5 120L110 123.5L106.5 120Z" fill={GOLD_DEEP} />
      <line x1="118" y1="120" x2="148" y2="120" stroke={`url(#${gold})`} strokeWidth="0.8" />
    </svg>
  );
}
