/// <reference types="vitest/config" />
import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { MODEL_URL } from './src/features/recognition/protocol';

const require = createRequire(import.meta.url);

/**
 * Размеры файлов ИИ без сжатия. По ним поток распознавания считает процент
 * загрузки и проверяет, что файл скачался целиком: сервер отдаёт файлы
 * сжатыми, и размер из заголовка ответа с ними не совпадает.
 */
const aiFileBytes = {
  runtime: statSync(require.resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm')).size,
  model: statSync(fileURLToPath(new URL(`./public${MODEL_URL}`, import.meta.url))).size,
};

/**
 * Номер этой сборки: на Vercel — коммит, иначе — время сборки. Он вшит в
 * код и лежит рядом с сайтом в version.json; открытая вкладка сверяет одно с
 * другим и так узнаёт, что вышла новая версия (src/shared/lib/app-update).
 */
const appVersion = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || Date.now().toString(36);

export default defineConfig({
  define: {
    __AI_FILE_BYTES__: JSON.stringify(aiFileBytes),
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      // В кэш service worker'а version.json не попадает (в globPatterns нет
      // json): вкладка должна видеть версию на сайте, а не в своём кэше.
      name: 'chrono-version-file',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify({ version: appVersion }),
        });
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'jewelry.tj — касса',
        short_name: 'jewelry.tj',
        description: 'Кассовая система ювелирного магазина',
        lang: 'ru',
        theme_color: '#f8f4ec',
        background_color: '#f8f4ec',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Оболочка приложения кэшируется, запросы к API — никогда: касса не
        // должна показывать остатки, устаревшие на неизвестное время.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallbackDenylist: [/^\/api/],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
        ],
      },
    }),
  ],
  // Поток распознавания — ES-модуль: движок ИИ внутри ищет свой файл
  // WebAssembly через import.meta.url, а в классическом потоке его нет.
  worker: { format: 'es' },
  // Движок ИИ в разработке отдаётся как есть: при предварительной сборке
  // зависимостей Vite он теряет путь к своему файлу WebAssembly.
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    // Не 5173: этот порт часто занят другими проектами, и тогда Vite молча
    // переезжает на соседний, а тесты и скрипты стучатся не туда.
    port: 5195,
    strictPort: true,
    proxy: {
      // В разработке фронт и бэк живут на разных портах; прокси убирает CORS
      // и делает адреса запросов такими же, как в бою.
      '/api': { target: 'http://localhost:3010', changeOrigin: true },
      '/socket.io': { target: 'http://localhost:3010', ws: true, changeOrigin: true },
    },
  },
  test: {
    // Сквозные проверки в e2e гоняет Playwright, здесь — только модульные.
    include: ['src/**/*.test.ts'],
  },
  build: {
    target: 'es2022',
    /**
     * Разбиение на чанки отдано Rollup.
     *
     * Ручной manualChunks здесь вредил: перечисленные в нём пакеты попадали в
     * начальный граф загрузки, и Vite добавлял для них modulepreload в
     * index.html. Библиотека графиков весом 388 КБ скачивалась при каждом
     * открытии кассы, хотя страница отчётов загружается лениво.
     *
     * Rollup сам выделяет чанки по границам динамических импортов, и тяжёлые
     * зависимости приходят только вместе со своей страницей.
     *
     * Стартовый чанк — оболочка кассы: React, роутер, Radix, словари на двух
     * языках — около 600 КБ. Предупреждение нужно, чтобы заметить случайно
     * попавшую туда тяжёлую библиотеку (графики, ИИ), а не рост словарей.
     */
    chunkSizeWarningLimit: 650,
  },
});
