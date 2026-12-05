/**
 * Генерация иконок приложения.
 *
 * PNG собирается вручную из пиксельного буфера, без графических библиотек:
 * иконка нужна ровно одна и простая, а тянуть в проект пакет обработки
 * изображений ради двух файлов не стоит.
 *
 * Рисунок — штрихкод на скруглённом квадрате фирменного цвета: он читается
 * даже в размере 48 пикселей на рабочем столе телефона.
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(here, '..', 'public');

const BRAND = [13, 148, 136]; // #0d9488
const WHITE = [255, 255, 255];

/** Таблица CRC32 для контрольных сумм блоков PNG. */
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (const byte of buffer) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
  }
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);

  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));

  return Buffer.concat([length, typeAndData, crc]);
}

/** Собирает PNG из массива пикселей RGBA. */
function encodePng(width, height, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // бит на канал
  header[9] = 6; // RGBA
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  // Каждая строка PNG начинается с байта фильтра; используем нулевой.
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    pixels.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function drawIcon(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const radius = Math.round(size * 0.22);

  const set = (x, y, [r, g, b]) => {
    const offset = (y * size + x) * 4;
    pixels[offset] = r;
    pixels[offset + 1] = g;
    pixels[offset + 2] = b;
    pixels[offset + 3] = 255;
  };

  // Скруглённый квадрат фирменного цвета.
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = Math.min(x, size - 1 - x);
      const dy = Math.min(y, size - 1 - y);

      const outsideCorner =
        dx < radius &&
        dy < radius &&
        (radius - dx) ** 2 + (radius - dy) ** 2 > radius ** 2;

      if (!outsideCorner) set(x, y, BRAND);
    }
  }

  // Полосы штрихкода разной ширины — узнаваемый силуэт.
  const widths = [2, 1, 3, 1, 2, 4, 1, 2, 1, 3];
  const unit = Math.max(1, Math.round(size / 34));
  const totalUnits = widths.reduce((sum, value) => sum + value + 1, -1);
  const barsWidth = totalUnits * unit;

  let cursor = Math.round((size - barsWidth) / 2);
  const top = Math.round(size * 0.28);
  const bottom = Math.round(size * 0.72);

  for (const barWidth of widths) {
    for (let x = cursor; x < cursor + barWidth * unit && x < size; x += 1) {
      for (let y = top; y < bottom; y += 1) {
        set(x, y, WHITE);
      }
    }
    cursor += (barWidth + 1) * unit;
  }

  return encodePng(size, size, pixels);
}

mkdirSync(publicDir, { recursive: true });

for (const size of [192, 512]) {
  writeFileSync(resolve(publicDir, `icon-${size}.png`), drawIcon(size));
}

writeFileSync(
  resolve(publicDir, 'favicon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#0d9488"/>
  <g fill="#fff">
    <rect x="16" y="18" width="4" height="28" rx="1"/>
    <rect x="23" y="18" width="2" height="28" rx="1"/>
    <rect x="28" y="18" width="6" height="28" rx="1"/>
    <rect x="37" y="18" width="2" height="28" rx="1"/>
    <rect x="42" y="18" width="4" height="28" rx="1"/>
  </g>
</svg>
`,
);

console.log('Иконки созданы: icon-192.png, icon-512.png, favicon.svg');
