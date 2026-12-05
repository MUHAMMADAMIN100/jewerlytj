// Каталог dist/cjs лежит внутри пакета с "type": "module", поэтому Node считает
// тамошние .js файлы модулями ES и падает на require. Локальный package.json с
// "type": "commonjs" переключает разбор только для этой папки.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const target = resolve(here, '..', 'dist', 'cjs', 'package.json');

mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify({ type: 'commonjs' }, null, 2) + '\n');
