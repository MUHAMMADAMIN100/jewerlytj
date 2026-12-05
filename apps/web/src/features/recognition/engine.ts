import { create } from 'zustand';
import { reloadIfNewVersion } from '@/shared/lib/app-update';
import type { WorkerRequest, WorkerResponse } from './protocol';

export { MODEL_ID } from './protocol';

/** Состояние модели: грузится ли она и сколько уже скачано. */
interface ModelState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  /** 0–99, пока файлы модели скачиваются; null — ничего не качается. */
  progress: number | null;
}

export const useModelState = create<ModelState>(() => ({ status: 'idle', progress: null }));

interface Pending {
  resolve: (value: Float32Array | null) => void;
  reject: (error: Error) => void;
}

let worker: Worker | null = null;
let sequence = 0;
const pending = new Map<number, Pending>();

/** Модель не загрузилась: все ждущие получают ошибку, поток уходит в отставку. */
function failAll(error: Error) {
  worker?.terminate();
  worker = null;
  useModelState.setState({ status: 'error', progress: null });
  for (const waiter of pending.values()) waiter.reject(error);
  pending.clear();
}

/**
 * Поток или файлы ИИ не загрузились. Если на сайте уже новая версия, значит,
 * старая вкладка ищет файлы, которых там больше нет: страница
 * перезагрузится, а «проверьте интернет» было бы неправдой.
 */
function failOrReload(error: Error) {
  void reloadIfNewVersion().then((reloading) => {
    if (!reloading) failAll(error);
  });
}

/**
 * Один поток на всё приложение: модель загружается в память один раз и
 * служит и форме фото товара, и распознаванию на кассе.
 */
function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const message = event.data;
    if (message.type === 'progress') {
      useModelState.setState({ status: 'loading', progress: message.progress });
      return;
    }
    if (message.type === 'error' && message.fatal) {
      failOrReload(new Error(message.message));
      return;
    }
    const waiter = pending.get(message.id);
    pending.delete(message.id);
    useModelState.setState({ status: 'ready', progress: null });
    if (message.type === 'error') waiter?.reject(new Error(message.message));
    else waiter?.resolve(message.type === 'vector' ? message.vector : null);
  };
  // Сам поток не запустился — его файл не скачался без сети или его уже нет
  // на сайте после выхода новой версии.
  worker.onerror = (event) => failOrReload(new Error(event.message || 'worker failed'));
  return worker;
}

/** Запрос без номера: номер выдаёт очередь. Omit по каждому варианту отдельно. */
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

function request(message: WithoutId<WorkerRequest>): Promise<Float32Array | null> {
  const id = (sequence += 1);
  if (useModelState.getState().status !== 'ready') {
    useModelState.setState({ status: 'loading' });
  }
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ ...message, id } as WorkerRequest);
  });
}

/** Загружает модель заранее — например, пока кассир наводит камеру. */
export async function preloadModel(): Promise<void> {
  await request({ type: 'load' });
}

/** Отпечаток снимка: вектор единичной длины. */
export async function embedImage(image: Blob): Promise<Float32Array> {
  const vector = await request({ type: 'embed', image });
  if (!vector) throw new Error('Модель не вернула отпечаток');
  return vector;
}

/** Вектор ↔ base64 для хранения на сервере. */
export function encodeVector(vector: Float32Array): string {
  const bytes = new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function decodeVector(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Float32Array(bytes.buffer);
}
