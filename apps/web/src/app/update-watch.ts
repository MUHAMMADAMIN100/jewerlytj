import type { createBrowserRouter } from 'react-router-dom';
import { isNewVersionOut, reloadForNewVersion, reloadIfNewVersion } from '@/shared/lib/app-update';

type AppRouter = ReturnType<typeof createBrowserRouter>;

/** Как часто сверять версию, пока вкладка открыта. */
const CHECK_INTERVAL_MS = 5 * 60_000;

/**
 * Следит, не вышла ли новая версия, и перезагружает страницу при следующем
 * переходе между разделами — раньше, чем вкладка попросит файл, которого
 * на сайте уже нет.
 *
 * Перезагрузка только на переходе: посреди продажи (касса, оплата, чек)
 * маршрут не меняется, и ничего не мигнёт, а при переходе прежний раздел
 * всё равно закрывается.
 *
 * С service worker «новая версия готова» — момент, когда новый worker взял
 * страницу под управление: в его кэше уже вся новая версия, и перезагрузка
 * получит именно её. Раньше этого старый worker отдал бы старую страницу.
 * Без worker'а перезагрузка и так идёт в сеть.
 */
export function watchForUpdates(router: AppRouter) {
  if (!import.meta.env.PROD) return;

  let updateReady = false;
  const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;

  // Первый worker — не обновление: до него страницей никто не управлял.
  let controlled = Boolean(sw?.controller);
  sw?.addEventListener('controllerchange', () => {
    if (controlled) updateReady = true;
    controlled = true;
  });

  async function check() {
    if (updateReady || !(await isNewVersionOut())) return;
    if (sw?.controller) {
      // Готовность придёт через controllerchange, когда новый worker
      // скачает версию целиком.
      const registration = await sw.getRegistration().catch(() => undefined);
      await registration?.update().catch(() => undefined);
    } else {
      updateReady = true;
    }
  }

  const checkSoon = () => void check();
  window.setInterval(checkSoon, CHECK_INTERVAL_MS);
  window.addEventListener('focus', checkSoon);
  window.addEventListener('online', checkSoon);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkSoon();
  });

  let pathname = router.state.location.pathname;
  router.subscribe((state) => {
    if (state.location.pathname === pathname) return;
    pathname = state.location.pathname;
    if (updateReady) reloadForNewVersion();
  });

  // Запасной путь для подгрузок, которые не обёрнуты в lazyWithReload: Vite
  // сообщает о любом несостоявшемся import(). Ошибку не гасим — её увидит
  // тот, кто грузил, а страница тем временем уже перезагружается.
  window.addEventListener('vite:preloadError', () => void reloadIfNewVersion());
}
