import { defineConfig, devices } from '@playwright/test';

/**
 * Сквозные проверки интерфейса.
 *
 * Гоняются в двух вьюпортах: телефон кассира и компьютер со сканером. Это не
 * дублирование — вёрстка кассы на них разная, и ошибки вроде перекрытой
 * нижней навигацией кнопки оплаты видны только на телефоне.
 *
 * Бэкенд должен быть запущен отдельно на порту 3010 с заполненной базой.
 *
 * E2E_BASE_URL и E2E_API_URL направляют проверки на развёрнутые фронтенд и
 * бэкенд — тогда локальный сервер разработки не запускается. Против рабочей
 * базы магазина так запускать нельзя: проверки заводят товары, продажи и
 * смены. Только против новой базы, которую после прогона очищают целиком.
 */
const BASE_URL = process.env.E2E_BASE_URL?.replace(/\/$/, '');

export default defineConfig({
  testDir: './e2e',
  // Тесты работают с одной базой и ходовыми товарами, поэтому идут по очереди:
  // параллельные продажи одного чехла делают ожидаемые остатки непредсказуемыми.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],

  use: {
    baseURL: BASE_URL ?? 'http://localhost:5195',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'ru-RU',
    timezoneId: 'Asia/Dushanbe',
  },

  projects: [
    // Вход выполняется один раз и сохраняется в файл: логин в каждом тесте
    // упирался в защиту от перебора паролей на стороне сервера.
    { name: 'setup', testMatch: /auth\.setup\.ts/ },

    {
      name: 'desktop',
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile',
      dependencies: ['setup'],
      use: {
        ...devices['Pixel 7'],
        // Разрешение камеры заранее: иначе окно сканера падает в состояние
        // ошибки и проверка проходит не тот путь, что у живого кассира.
        permissions: ['camera'],
      },
    },
  ],

  webServer: BASE_URL
    ? undefined
    : {
        command: 'npm run dev',
        url: 'http://localhost:5195',
        reuseExistingServer: true,
        timeout: 60_000,
      },
});
