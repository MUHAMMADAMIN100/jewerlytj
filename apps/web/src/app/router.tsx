import { Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, Outlet } from 'react-router-dom';
import { lazyWithReload } from '@/shared/lib/lazy-with-reload';
import { useAuthStore } from '@/entities/auth/model';
import { AppLayout } from './AppLayout';
import { RouteError } from './RouteError';
import { RouteFallback } from './RouteFallback';

/**
 * Маршруты.
 *
 * Каждая страница загружается отдельным файлом и только когда кассир на неё
 * заходит. Касса открывается, не скачивая ни графики отчётов, ни библиотеку
 * сканирования, ни экраны настроек. Если файла страницы на сайте уже нет —
 * вышла новая версия, — lazyWithReload перезагружает страницу.
 */
const LoginPage = lazyWithReload(() => import('@/pages/login/LoginPage'));
const PosPage = lazyWithReload(() => import('@/pages/pos/PosPage'));
const ProductsPage = lazyWithReload(() => import('@/pages/products/ProductsPage'));
const OutOfStockPage = lazyWithReload(() => import('@/pages/out-of-stock/OutOfStockPage'));
const PurchasesPage = lazyWithReload(() => import('@/pages/purchases/PurchasesPage'));
const SalesPage = lazyWithReload(() => import('@/pages/sales/SalesPage'));
const DebtsPage = lazyWithReload(() => import('@/pages/debts/DebtsPage'));
const OrdersPage = lazyWithReload(() => import('@/pages/orders/OrdersPage'));
const ExpensesPage = lazyWithReload(() => import('@/pages/expenses/ExpensesPage'));
const ReportsPage = lazyWithReload(() => import('@/pages/reports/ReportsPage'));
const SettingsPage = lazyWithReload(() => import('@/pages/settings/SettingsPage'));
const ShiftPage = lazyWithReload(() => import('@/pages/shift/ShiftPage'));

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<RouteFallback />}>{children}</Suspense>;
}

/** Пускает дальше только вошедших. */
function RequireAuth() {
  const status = useAuthStore((state) => state.status);
  if (status !== 'authenticated') return <Navigate to="/login" replace />;
  return <Outlet />;
}

/** Страницы владельца: закупочные цены, прибыль, настройки. */
function RequireOwner() {
  const role = useAuthStore((state) => state.user?.role);
  if (role !== 'OWNER') return <Navigate to="/" replace />;
  return <Outlet />;
}

export const router = createBrowserRouter([
  {
    path: '/login',
    errorElement: <RouteError fullScreen />,
    element: (
      <Lazy>
        <LoginPage />
      </Lazy>
    ),
  },
  {
    element: <RequireAuth />,
    errorElement: <RouteError fullScreen />,
    children: [
      {
        element: <AppLayout />,
        children: [
          {
            // Ошибка страницы показывается внутри оболочки: меню остаётся,
            // и можно уйти в другой раздел.
            errorElement: <RouteError />,
            children: [
              {
                index: true,
                element: (
                  <Lazy>
                    <PosPage />
                  </Lazy>
                ),
              },
              {
                path: 'shift',
                element: (
                  <Lazy>
                    <ShiftPage />
                  </Lazy>
                ),
              },
              {
                path: 'products',
                element: (
                  <Lazy>
                    <ProductsPage />
                  </Lazy>
                ),
              },
              {
                // Чего нет в наличии — видят оба и приходуют прямо отсюда.
                path: 'out-of-stock',
                element: (
                  <Lazy>
                    <OutOfStockPage />
                  </Lazy>
                ),
              },
              {
                path: 'sales',
                element: (
                  <Lazy>
                    <SalesPage />
                  </Lazy>
                ),
              },
              {
                // Долги видит и кассир: должник приходит гасить к любой кассе.
                path: 'debts',
                element: (
                  <Lazy>
                    <DebtsPage />
                  </Lazy>
                ),
              },
              {
                // Заказы с сайта: вносят и продают владелец и кассир.
                path: 'orders',
                element: (
                  <Lazy>
                    <OrdersPage />
                  </Lazy>
                ),
              },
              {
                // Расходы записывают оба: кассир — то, что выдал из кассы.
                path: 'expenses',
                element: (
                  <Lazy>
                    <ExpensesPage />
                  </Lazy>
                ),
              },
              {
                // Приход вносят оба: кассир — с ценой из накладной.
                path: 'purchases',
                element: (
                  <Lazy>
                    <PurchasesPage />
                  </Lazy>
                ),
              },
              {
                element: <RequireOwner />,
                children: [
                  {
                    path: 'reports',
                    element: (
                      <Lazy>
                        <ReportsPage />
                      </Lazy>
                    ),
                  },
                  {
                    // Раздел настроек — часть адреса: /settings/store и так далее.
                    path: 'settings/:section?',
                    element: (
                      <Lazy>
                        <SettingsPage />
                      </Lazy>
                    ),
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);
