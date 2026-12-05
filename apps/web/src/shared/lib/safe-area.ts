const BOUNDARY_ID = 'safe-area-boundary';

/**
 * Невидимая рамка по безопасной области экрана — без строки телефона с часами
 * сверху и домашней полоски снизу. Там, где их рисует сама система (Android,
 * обычный браузер, компьютер), рамка совпадает с экраном.
 *
 * Нужна всплывающим спискам и меню: библиотека, которая их ставит, держит
 * список внутри переданного элемента. Под часами пункт списка не нажать —
 * касание открывает шторку телефона. Границы рамки задаёт CSS, и читаются
 * они в момент открытия списка, поэтому поворот экрана учитывается сам.
 * Вёрстке страниц рамка не нужна: там хватает env() в стилях (см.
 * .status-bar-shade в index.css).
 */
export function safeAreaBoundary(): HTMLElement {
  const existing = document.getElementById(BOUNDARY_ID);
  if (existing) return existing;

  const boundary = document.createElement('div');
  boundary.id = BOUNDARY_ID;
  boundary.setAttribute('aria-hidden', 'true');
  boundary.style.cssText = [
    'position:fixed',
    'top:env(safe-area-inset-top,0px)',
    'right:env(safe-area-inset-right,0px)',
    'bottom:env(safe-area-inset-bottom,0px)',
    'left:env(safe-area-inset-left,0px)',
    'visibility:hidden',
    'pointer-events:none',
  ].join(';');
  document.body.append(boundary);
  return boundary;
}
