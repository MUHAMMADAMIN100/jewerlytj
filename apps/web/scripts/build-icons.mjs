/**
 * Иконки приложения из фирменного знака jewelry.tj: favicon.svg, icon-192.png,
 * icon-512.png. Контуры бриллианта и цвета берутся прямо из
 * src/shared/ui/brand.tsx, так что знак в приложении и иконки не разойдутся.
 *
 * Запуск: node scripts/build-icons.mjs
 * PNG рисует браузер Playwright — отдельный растеризатор не нужен.
 */
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const brand = readFileSync('src/shared/ui/brand.tsx', 'utf8');
const read = (name) => brand.match(new RegExp(`const ${name} =\\s*'([^']+)'`))?.[1];
const outline = read('GEM_OUTLINE');
const facets = read('GEM_FACETS');
const plate = read('PLATE');
const goldLight = read('GOLD_LIGHT');
const goldDeep = read('GOLD_DEEP');
const stoneTop = read('STONE_TOP');
const stoneBottom = read('STONE_BOTTOM');
if (![outline, facets, plate, goldLight, goldDeep, stoneTop, stoneBottom].every(Boolean)) {
  throw new Error('В brand.tsx не найдены контуры или цвета знака');
}

const defs =
  `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${goldLight}"/><stop offset="100%" stop-color="${goldDeep}"/></linearGradient>` +
  `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${stoneTop}"/><stop offset="100%" stop-color="${stoneBottom}"/></linearGradient>`;

/**
 * favicon — скруглённая плашка с тонкой кромкой, как в меню, и линиями
 * потолще: во вкладке браузера знак всего 16 px. Иконка телефона — во весь
 * квадрат и без кромки: система сама обрезает её кругом или «капсулой».
 */
function svg({ square }) {
  const base = square
    ? `<rect width="64" height="64" fill="${plate}"/>`
    : `<rect x="1" y="1" width="62" height="62" rx="16" fill="${plate}"/><rect x="1.5" y="1.5" width="61" height="61" rx="15.5" fill="none" stroke="url(#g)" stroke-width="1.4" opacity="0.7"/>`;
  const stroke = square ? 1.6 : 2.6;
  const body =
    `<path d="${outline}" fill="url(#s)"/>` +
    `<path d="${outline}" fill="none" stroke="url(#g)" stroke-width="${stroke}" stroke-linejoin="round"/>` +
    `<path d="${facets}" fill="none" stroke="url(#g)" stroke-width="${stroke * 0.8}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const scaled = square
    ? `<g transform="translate(32 32) scale(1.05) translate(-32 -32)">${body}</g>`
    : body;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs>${defs}</defs>${base}${scaled}</svg>`;
}

writeFileSync('public/favicon.svg', svg({ square: false }));

const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of [192, 512]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:${plate}">${svg({ square: true }).replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  await page.screenshot({ path: `public/icon-${size}.png`, omitBackground: false });
  console.log(`icon-${size}.png`);
}
await browser.close();
