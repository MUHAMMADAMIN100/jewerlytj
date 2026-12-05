/**
 * Модель распознавания — DINOv2 small (Meta, лицензия Apache 2.0) в формате
 * ONNX с весами, сжатыми до 8 бит: 24 МБ. Лежит на нашем же сайте.
 *
 * Имя модели записывается рядом с каждым отпечатком. Отпечатки разных моделей
 * между собой не сравнимы: сменится модель — меняем имя, а с ним и папку, и
 * касса сама пересчитает старые отпечатки.
 */
export const MODEL_ID = 'dinov2-small-q8';

export const MODEL_URL = `/models/${MODEL_ID}/model.onnx`;

export type WorkerRequest =
  { type: 'load'; id: number } | { type: 'embed'; id: number; image: Blob };

export type WorkerResponse =
  | { type: 'progress'; progress: number }
  | { type: 'ready'; id: number; model: string }
  | { type: 'vector'; id: number; model: string; vector: Float32Array }
  /** fatal — не загрузилась сама модель, а не один снимок. */
  | { type: 'error'; id: number; message: string; fatal: boolean };
