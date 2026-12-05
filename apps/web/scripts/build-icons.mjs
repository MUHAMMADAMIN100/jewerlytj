/**
 * Иконки приложения из фирменного знака jewelry.tj: favicon.svg, icon-192.png,
 * icon-512.png. Контуры бриллианта берутся прямо из src/shared/ui/brand.tsx,
 * так что знак в приложении и иконки не разойдутся.
 *
 * Запуск: node scripts/build-icons.mjs
 * PNG рисует браузер Playwright — отдельный растеризатор не нужен.
 */
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const brand = readFileSync('src/shared/ui/brand.tsx', 'utf8');
const outline = brand.match(/const GEM_OUTLINE =\s*'([^']+)'/)?.[1];
const facets = brand.match(/const GEM_FACETS =\s*'([^']+)'/)?.[1];
if (!outline || !facets) throw new Error('В brand.tsx не найдены контуры GEM_OUTLINE и GEM_FACETS');

const gradient =
  '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f3d48a"/><stop offset="45%" stop-color="#e1b761"/><stop offset="100%" stop-color="#b98232"/></linearGradient>';

/**
 * favicon — скруглённая плашка с рамкой, как в меню. Иконка телефона —
 * во весь квадрат и без рамки: система сама обрезает её кругом или
 * «капсулой», и рамка легла бы криво. Бриллиант чуть крупнее — его видно под
 * пальцем на рабочем столе, и он всё равно внутри безопасного круга.
 */
function svg({ square }) {
  const plate = square
    ? '<rect width="64" height="64" fill="#0b1222"/>'
    : '<rect x="1" y="1" width="62" height="62" rx="15" fill="#0b1222"/><rect x="4.5" y="4.5" width="55" height="55" rx="12" fill="none" stroke="url(#g)" stroke-width="1.2" opacity="0.8"/>';
  const body = `<path d="${outline}" fill="url(#g)"/><path d="${facets}" fill="none" stroke="#0b1222" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"/>`;
  const scaled = square
    ? `<g transform="translate(32 32) scale(1.05) translate(-32 -32)">${body}</g>`
    : body;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs>${gradient}</defs>${plate}${scaled}</svg>`;
}

writeFileSync('public/favicon.svg', svg({ square: false }));

const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of [192, 512]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:#0b1222">${svg({ square: true }).replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  await page.screenshot({ path: `public/icon-${size}.png`, omitBackground: false });
  console.log(`icon-${size}.png`);
}
await browser.close();
