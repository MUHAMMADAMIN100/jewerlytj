/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm';
import runtimeUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { MODEL_ID, MODEL_URL, type WorkerRequest, type WorkerResponse } from './protocol';

/**
 * Фоновый поток с моделью распознавания.
 *
 * И модель, и движок, который её исполняет (ONNX Runtime на WebAssembly),
 * лежат на нашем же сайте — касса не зависит ни от чьих серверов. Скачиваются
 * они один раз и хранятся в кэше браузера, дальше распознавание работает без
 * интернета. Считает модель здесь, а не в основном потоке, чтобы касса не
 * замирала на время расчёта.
 */
const scope = self as unknown as DedicatedWorkerGlobalScope;

// Служебные замечания движка при загрузке модели кассиру не нужны.
ort.env.logLevel = 'error';

/** Кэш браузера для файлов ИИ: переживает перезагрузку и работу без сети. */
const CACHE_NAME = 'chrono-ai';

/** Снимок готовится так же, как при обучении DINOv2. */
const SHORT_SIDE = 256;
const INPUT_SIZE = 224;
const MEAN = [0.485, 0.456, 0.406] as const;
const STD = [0.229, 0.224, 0.225] as const;

function post(message: WorkerResponse, transfer: Transferable[] = []) {
  scope.postMessage(message, transfer);
}

async function openCache(): Promise<Cache | null> {
  try {
    return await caches.open(CACHE_NAME);
  } catch {
    // Кэша нет (приватный режим, сайт не по https) — файлы качаются каждый раз.
    return null;
  }
}

/**
 * Файл из кэша, а если его там нет — из сети.
 *
 * В кэш попадает только файл ровно ожидаемого размера: оборванная загрузка
 * или страница входа в Wi-Fi вместо файла не должны сохраниться навсегда.
 */
async function fetchCached(
  url: string,
  expectedBytes: number,
  cache: Cache | null,
  onBytes: (bytes: number) => void,
): Promise<{ bytes: ArrayBuffer; downloaded: boolean }> {
  const cached = await cache?.match(url);
  if (cached) {
    const bytes = await cached.arrayBuffer();
    if (bytes.byteLength === expectedBytes) return { bytes, downloaded: false };
  }

  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${url}: HTTP ${response.status}`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onBytes(received);
  }
  if (received !== expectedBytes) {
    throw new Error(`${url}: получено ${received} байт вместо ${expectedBytes}`);
  }

  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  // Не сохранилось (мало места на устройстве) — не беда: скачаем в другой раз.
  await cache?.put(url, new Response(bytes)).catch(() => undefined);
  return { bytes: bytes.buffer, downloaded: true };
}

/** Убирает из кэша файлы прежних версий, чтобы они не занимали место. */
async function forgetOldFiles(cache: Cache | null) {
  if (!cache) return;
  const current = new Set(
    [runtimeUrl, MODEL_URL].map((url) => new URL(url, scope.location.href).href),
  );
  for (const request of await cache.keys()) {
    if (!current.has(request.url)) await cache.delete(request);
  }
}

let session: Promise<ort.InferenceSession> | null = null;

function loadSession(): Promise<ort.InferenceSession> {
  if (session) return session;
  session = (async () => {
    const cache = await openCache();
    const received = { runtime: 0, model: 0 };
    const total = __AI_FILE_BYTES__.runtime + __AI_FILE_BYTES__.model;
    let reported = -1;
    // Процент — по байтам без сжатия: сервер отдаёт файлы сжатыми, и размер
    // из заголовка ответа не совпал бы с тем, что приходит в браузер.
    const report = () => {
      const percent = Math.min(99, Math.floor(((received.runtime + received.model) / total) * 100));
      if (percent === reported) return;
      reported = percent;
      post({ type: 'progress', progress: percent });
    };

    const [runtime, model] = await Promise.all([
      fetchCached(runtimeUrl, __AI_FILE_BYTES__.runtime, cache, (bytes) => {
        received.runtime = bytes;
        report();
      }),
      fetchCached(MODEL_URL, __AI_FILE_BYTES__.model, cache, (bytes) => {
        received.model = bytes;
        report();
      }),
    ]);

    ort.env.wasm.wasmBinary = runtime.bytes;
    const created = await ort.InferenceSession.create(new Uint8Array(model.bytes), {
      executionProviders: ['wasm'],
    });
    if (runtime.downloaded || model.downloaded) void forgetOldFiles(cache).catch(() => undefined);
    return created;
  })();
  return session;
}

/** Снимок → тензор 1×3×224×224: короткая сторона 256, центральный квадрат 224. */
async function toPixels(image: Blob): Promise<ort.Tensor> {
  const bitmap = await createImageBitmap(image);
  const scale = Math.max(SHORT_SIDE / bitmap.width, SHORT_SIDE / bitmap.height);
  // Поправка на погрешность дробей: 255,9999 — это 256.
  const width = Math.floor(bitmap.width * scale + 1e-6);
  const height = Math.floor(bitmap.height * scale + 1e-6);

  const resized = new OffscreenCanvas(width, height);
  resized.getContext('2d')!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const square = new OffscreenCanvas(INPUT_SIZE, INPUT_SIZE);
  const context = square.getContext('2d', { willReadFrequently: true })!;
  const left = (width - INPUT_SIZE) / 2;
  const top = (height - INPUT_SIZE) / 2;
  context.drawImage(resized, left, top, INPUT_SIZE, INPUT_SIZE, 0, 0, INPUT_SIZE, INPUT_SIZE);
  const { data } = context.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE);

  // Пиксели RGBA подряд → три плоскости R, G, B, нормированные как ImageNet.
  const plane = INPUT_SIZE * INPUT_SIZE;
  const pixels = new Float32Array(3 * plane);
  for (let index = 0; index < plane; index += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      pixels[channel * plane + index] =
        (data[index * 4 + channel]! / 255 - MEAN[channel]!) / STD[channel]!;
    }
  }
  return new ort.Tensor('float32', pixels, [1, 3, INPUT_SIZE, INPUT_SIZE]);
}

/** Вектор единичной длины: сходство тогда — просто скалярное произведение. */
function normalize(vector: Float32Array): Float32Array {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const norm = Math.sqrt(sum) || 1;
  const result = new Float32Array(vector.length);
  for (let index = 0; index < vector.length; index += 1) result[index] = vector[index]! / norm;
  return result;
}

async function embed(model: ort.InferenceSession, image: Blob): Promise<Float32Array> {
  const outputs = await model.run({ [model.inputNames[0]!]: await toPixels(image) });
  const hidden = outputs[model.outputNames[0]!]!;
  // Модель отдаёт векторы всех фрагментов снимка; первый — CLS, общий вектор
  // всего кадра (у DINOv2 уже после нормализации слоя). На проверке с фото
  // часов он точнее, чем среднее по фрагментам.
  const size = hidden.dims.at(-1)!;
  return normalize((hidden.data as Float32Array).slice(0, size));
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function handle(request: WorkerRequest) {
  let model: ort.InferenceSession;
  try {
    model = await loadSession();
  } catch (error) {
    // Движок WebAssembly после сбоя в этом потоке уже не запустится —
    // страница заведёт новый поток для следующей попытки.
    post({ type: 'error', id: request.id, message: message(error), fatal: true });
    return;
  }

  if (request.type === 'load') {
    post({ type: 'ready', id: request.id, model: MODEL_ID });
    return;
  }
  try {
    const vector = await embed(model, request.image);
    post({ type: 'vector', id: request.id, model: MODEL_ID, vector }, [vector.buffer]);
  } catch (error) {
    // Не открылся один снимок — модель при этом цела.
    post({ type: 'error', id: request.id, message: message(error), fatal: false });
  }
}

// Запросы по очереди: сессия считает один снимок за раз.
let queue = Promise.resolve();
scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  queue = queue.then(() => handle(request));
};
