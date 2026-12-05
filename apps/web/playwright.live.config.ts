import { defineConfig } from '@playwright/test';

/**
 * Проверка развёрнутого сайта живым сценарием: e2e-live/walkthrough.spec.ts.
 *
 * Сценарий проводит продажи и смены — запускать только на новой базе, которую
 * после прогона очищают целиком. Адреса и вход — в переменных окружения,
 * см. описание в самом сценарии.
 */
export default defineConfig({
  testDir: './e2e-live',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  outputDir: 'test-results/live',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'ru-RU',
    timezoneId: 'Asia/Dushanbe',
  },
});
