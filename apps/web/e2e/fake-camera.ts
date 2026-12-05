import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Поддельная камера со штрихкодом.
 *
 * Chromium умеет брать «камеру» из видеофайла в формате Y4M. Файл рисуется
 * здесь же: белый кадр с настоящим штрихкодом EAN-13 посередине. Так сканер
 * проверяется целиком — от кадра камеры до товара в корзине, — а не только
 * открытие окна.
 */

const WIDTH = 640;
const HEIGHT = 480;
/** Ширина одного модуля штрихкода в пикселях кадра. */
const MODULE = 2;
const BAR_HEIGHT = 160;

const L_CODES = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G_CODES = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R_CODES = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

function ean13Modules(code: string): string {
  const digits = [...code].map(Number);
  const parity = PARITY[digits[0]!]!;
  let bits = '101';
  for (let index = 1; index <= 6; index += 1) {
    const digit = digits[index]!;
    bits += parity[index - 1] === 'L' ? L_CODES[digit] : G_CODES[digit];
  }
  bits += '01010';
  for (let index = 7; index <= 12; index += 1) bits += R_CODES[digits[index]!];
  return bits + '101';
}

/** Пишет Y4M-файл с одним кадром и возвращает путь к нему. */
export function makeBarcodeVideo(code: string): string {
  const luma = Buffer.alloc(WIDTH * HEIGHT, 235);
  const modules = ean13Modules(code);
  const left = Math.floor((WIDTH - modules.length * MODULE) / 2);
  const top = Math.floor((HEIGHT - BAR_HEIGHT) / 2);

  for (let module = 0; module < modules.length; module += 1) {
    if (modules[module] !== '1') continue;
    for (let y = top; y < top + BAR_HEIGHT; y += 1) {
      for (let x = 0; x < MODULE; x += 1) luma[y * WIDTH + left + module * MODULE + x] = 16;
    }
  }

  const chroma = Buffer.alloc((WIDTH / 2) * (HEIGHT / 2) * 2, 128);
  const header = Buffer.from(`YUV4MPEG2 W${WIDTH} H${HEIGHT} F30:1 Ip A1:1 C420jpeg\n`);
  const frame = Buffer.concat([Buffer.from('FRAME\n'), luma, chroma]);

  const directory = join(tmpdir(), 'chrono-e2e');
  mkdirSync(directory, { recursive: true });
  const path = join(directory, `barcode-${code}.y4m`);
  writeFileSync(path, Buffer.concat([header, frame]));
  return path;
}

export function fakeCameraLaunchOptions(code: string) {
  return {
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${makeBarcodeVideo(code)}`,
    ],
  };
}
