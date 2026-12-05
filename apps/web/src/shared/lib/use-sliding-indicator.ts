import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

export interface IndicatorBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Положение «подложки» под выбранным пунктом меню.
 *
 * Подложка одна на всё меню и переезжает к новому пункту, а не гаснет в
 * одном месте и зажигается в другом: видно, откуда и куда перешёл кассир.
 * Первое положение ставится без анимации (`ready` ещё false) — иначе при
 * открытии экрана подложка выезжала бы из угла.
 */
export function useSlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  selector: string,
  key: unknown,
): { box: IndicatorBox | null; ready: boolean } {
  const [box, setBox] = useState<IndicatorBox | null>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const measure = () => {
      const active = container.querySelector<HTMLElement>(selector);
      if (!active) {
        setBox(null);
        return;
      }
      const outer = container.getBoundingClientRect();
      const inner = active.getBoundingClientRect();
      setBox({
        left: inner.left - outer.left + container.scrollLeft,
        top: inner.top - outer.top + container.scrollTop,
        width: inner.width,
        height: inner.height,
      });
    };
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [containerRef, selector, key]);

  useEffect(() => {
    if (!box || ready) return;
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, [box, ready]);

  return { box, ready };
}
