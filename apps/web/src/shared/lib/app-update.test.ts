import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** sessionStorage вкладки: переживает перезагрузку, поэтому общий на «загрузки» модуля. */
function fakeStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const reload = vi.fn();

/** Свежая «загрузка страницы»: модуль заново, sessionStorage прежний. */
async function loadModule() {
  vi.resetModules();
  return import('./app-update');
}

function siteVersion(version: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ version }), { status: 200 })),
  );
}

beforeEach(() => {
  reload.mockReset();
  vi.stubGlobal('sessionStorage', fakeStorage());
  vi.stubGlobal('window', { location: { reload } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('ошибка загрузки файла раздела', () => {
  it('узнаётся во всех браузерах и у Vite', async () => {
    const { isChunkLoadError } = await loadModule();
    for (const message of [
      'Failed to fetch dynamically imported module: https://x.app/assets/ProductsPage-CocNNYdQ.js',
      'error loading dynamically imported module: https://x.app/assets/a.js',
      'Importing a module script failed.',
      'Unable to preload CSS for /assets/ReportsPage-1.css',
    ]) {
      expect(isChunkLoadError(new TypeError(message)), message).toBe(true);
    }
  });

  it('обычная ошибка в коде — не она', async () => {
    const { isChunkLoadError } = await loadModule();
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(
      false,
    );
    expect(isChunkLoadError(null)).toBe(false);
  });
});

describe('перезагрузка ради новой версии', () => {
  it('на сайте новая версия — страница перезагружается, после неё «Приложение обновлено» один раз', async () => {
    siteVersion('другая-версия');
    const update = await loadModule();

    expect(await update.reloadIfNewVersion()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(update.isReloading()).toBe(true);

    const afterReload = await loadModule();
    expect(afterReload.consumeUpdateNotice()).toBe(true);
    expect(afterReload.consumeUpdateNotice()).toBe(false);
  });

  it('версия та же — не перезагружается: значит, нет связи или файл сломан', async () => {
    siteVersion(__APP_VERSION__);
    const update = await loadModule();

    expect(await update.reloadIfNewVersion()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(update.consumeUpdateNotice()).toBe(false);
  });

  it('нет сети или вместо version.json пришла страница — не перезагружается', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await (await loadModule()).reloadIfNewVersion()).toBe(false);

    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>', { status: 200 })));
    expect(await (await loadModule()).reloadIfNewVersion()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('второй раз подряд не перезагружается — без мигания по кругу', async () => {
    vi.useFakeTimers();
    siteVersion('другая-версия');
    expect(await (await loadModule()).reloadIfNewVersion()).toBe(true);

    // Через 10 секунд файл снова не нашёлся: дело уже не в версии.
    vi.advanceTimersByTime(10_000);
    expect(await (await loadModule()).reloadIfNewVersion()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // Через полминуты — можно снова.
    vi.advanceTimersByTime(30_000);
    expect(await (await loadModule()).reloadIfNewVersion()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
