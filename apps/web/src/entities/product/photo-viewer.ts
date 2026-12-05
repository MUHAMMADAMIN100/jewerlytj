import { create } from 'zustand';
import { photoUrl } from './api';

/** Снимок, открытый в окне просмотра. */
export interface ViewedPhoto {
  /** Полный кадр — в тех пропорциях, как его сняли. */
  src: string;
  /**
   * Маленькая копия из списка. Она уже в кэше браузера и показывается
   * сразу, пока грузится полный кадр.
   */
  preview: string;
  /** Название товара — подпись для программ чтения с экрана. */
  name: string;
}

interface PhotoViewerState {
  photo: ViewedPhoto | null;
  /** Когда окно открыли — по часам performance.now(), как у событий. */
  openedAt: number;
  open: (photo: ViewedPhoto) => void;
  close: () => void;
}

/**
 * Окно просмотра фото одно на всё приложение (см. PhotoViewer): открыть его
 * можно из списка товаров, из карточки и из формы, не протаскивая состояние
 * через каждый экран.
 */
export const usePhotoViewerStore = create<PhotoViewerState>((set) => ({
  photo: null,
  openedAt: 0,
  open: (photo) => set({ photo, openedAt: performance.now() }),
  close: () => set({ photo: null }),
}));

/** Открывает снимок целиком. */
export function openPhoto(photo: ViewedPhoto): void {
  usePhotoViewerStore.getState().open(photo);
}

/** Открывает сохранённое фото товара целиком. */
export function openProductPhoto(photoId: string, name: string): void {
  openPhoto({ src: photoUrl(photoId, 'full'), preview: photoUrl(photoId), name });
}
