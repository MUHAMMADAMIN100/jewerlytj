import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { isChunkLoadError, isReloading, reloadIfNewVersion } from './app-update';

/** Не исполнится никогда: страница уже перезагружается, пусть пока висит заглушка. */
function never<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

/**
 * React.lazy, который переживает выход новой версии.
 *
 * Файл раздела не нашёлся, а на сайте уже новая версия — страница
 * перезагружается сама, и до перезагрузки на экране заглушка загрузки, а не
 * ошибка. Любая другая ошибка уходит к экрану ошибки маршрута.
 */
// Ограничение типа — как у самого React.lazy: с ним свойства компонента
// выводятся из import() без подсказок.
export function lazyWithReload<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(async () => {
    if (isReloading()) return never<{ default: T }>();
    try {
      return await factory();
    } catch (error) {
      if (isChunkLoadError(error) && (await reloadIfNewVersion())) return never<{ default: T }>();
      throw error;
    }
  });
}
