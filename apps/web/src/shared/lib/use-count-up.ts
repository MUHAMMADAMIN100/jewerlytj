import { useEffect, useRef, useState } from 'react';

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * Число, которое «досчитывает» до нового значения.
 *
 * Сумма не перескакивает, а пробегает от прежнего значения к новому за
 * полсекунды с замедлением в конце — глаз видит, в какую сторону она
 * изменилась. Последний кадр всегда ровно новое значение, а при системном
 * запрете анимаций оно ставится сразу.
 *
 * `from` — откуда считать при первом показе (например, 0 у итога продажи).
 * Без него первое значение показывается сразу, а считается только смена.
 */
export function useCountUp(
  value: number,
  { duration = 520, from }: { duration?: number; from?: number } = {},
): number {
  const [shown, setShown] = useState(from ?? value);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  useEffect(() => {
    const start = shownRef.current;
    if (start === value) return;
    if (duration <= 0 || prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
      setShown(value);
      return;
    }

    let frame = 0;
    const began = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - began) / duration);
      // Экспоненциальное замедление: быстро в начале, мягко у цели.
      const eased = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      setShown(progress === 1 ? value : Math.round(start + (value - start) * eased));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  return shown;
}
