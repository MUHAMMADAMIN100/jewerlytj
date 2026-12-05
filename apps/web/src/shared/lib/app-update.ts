/**
 * Переход на новую версию приложения без «белого экрана».
 *
 * Каждая выкладка меняет имена файлов разделов — в имени отпечаток
 * содержимого, — а Vercel хранит файлы только последней версии. Вкладка,
 * открытая до выкладки, просила файл, которого уже нет, и падала на
 * английскую страницу ошибки. Теперь:
 * — файл раздела не нашёлся, а на сайте уже новая версия — страница один раз
 *   перезагружается сама и открывает тот же раздел (вход и корзина живут в
 *   localStorage и переживают перезагрузку);
 * — о новой версии приложение узнаёт и заранее (см. app/update-watch) и
 *   перезагружается при следующем переходе между разделами;
 * — после такой перезагрузки кассир видит «Приложение обновлено».
 *
 * Номер версии вшивается в сборку (__APP_VERSION__) и лежит рядом с сайтом в
 * version.json: если они разошлись, на сайте уже другая версия.
 */

/** Когда страница последний раз перезагружалась ради новой версии. */
const RELOAD_KEY = 'chrono.updateReloadAt';
/** Показать после перезагрузки «Приложение обновлено». */
const NOTICE_KEY = 'chrono.updateNotice';
/**
 * Не чаще раза в полминуты: если и после перезагрузки файл не грузится,
 * дело уже не в версии, и кассир должен увидеть экран ошибки, а не мигание.
 */
const RELOAD_COOLDOWN_MS = 30_000;

let reloading = false;

/**
 * Ошибка загрузки файла раздела, а не ошибка в коде.
 *
 * Текст у браузеров разный: Chrome — «Failed to fetch dynamically imported
 * module», Firefox — «error loading dynamically imported module», Safari —
 * «Importing a module script failed»; Vite пишет «Unable to preload CSS».
 */
export function isChunkLoadError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? '');
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css/i.test(
    text,
  );
}

/** Страница уже перезагружается: начинать новые загрузки незачем. */
export function isReloading(): boolean {
  return reloading;
}

/**
 * Номер версии, которая сейчас лежит на сайте; null — узнать не удалось.
 *
 * Без кэша и мимо service worker: version.json не входит в его кэш, а
 * метка в адресе не даёт браузеру или CDN вернуть старый ответ.
 */
export async function fetchLatestVersion(): Promise<string | null> {
  try {
    const response = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return null;
    const data = (await response.json()) as { version?: unknown };
    return typeof data.version === 'string' ? data.version : null;
  } catch {
    // Нет сети, или на сайте ещё версия без version.json (вместо него
    // приходит страница приложения, и разбор JSON падает).
    return null;
  }
}

/** На сайте уже другая версия, чем запущена в этой вкладке. */
export async function isNewVersionOut(): Promise<boolean> {
  const latest = await fetchLatestVersion();
  return latest !== null && latest !== __APP_VERSION__;
}

function readNumber(key: string): number {
  try {
    return Number(sessionStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}

/**
 * Перезагружает страницу ради новой версии; false — не стала (только что
 * уже перезагружалась).
 */
export function reloadForNewVersion(): boolean {
  if (reloading) return true;
  if (Date.now() - readNumber(RELOAD_KEY) < RELOAD_COOLDOWN_MS) return false;

  try {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    sessionStorage.setItem(NOTICE_KEY, '1');
  } catch {
    // Без sessionStorage не будет подсказки после перезагрузки и защиты от
    // повтора; сама перезагрузка важнее.
  }
  reloading = true;
  window.location.reload();
  return true;
}

/**
 * Файл не загрузился: если на сайте новая версия — перезагрузиться.
 * true — страница перезагружается, ошибку показывать не нужно.
 */
export async function reloadIfNewVersion(): Promise<boolean> {
  if (reloading) return true;
  if (!(await isNewVersionOut())) return false;
  return reloadForNewVersion();
}

/** Страница только что перезагрузилась ради новой версии — сказать об этом один раз. */
export function consumeUpdateNotice(): boolean {
  try {
    if (sessionStorage.getItem(NOTICE_KEY) !== '1') return false;
    sessionStorage.removeItem(NOTICE_KEY);
    return true;
  } catch {
    return false;
  }
}
