/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  /**
   * Адрес бэкенда.
   *
   * В разработке пуст: запросы идут через прокси Vite на тот же порт, что и
   * сам фронтенд. В бою указывает на Railway, потому что фронт живёт на
   * Vercel и относительный путь попал бы не туда.
   */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Размеры файлов ИИ без сжатия, байт; подставляет Vite при сборке. */
declare const __AI_FILE_BYTES__: { runtime: number; model: number };

/** Номер сборки — тот же, что в version.json рядом с сайтом; подставляет Vite. */
declare const __APP_VERSION__: string;
