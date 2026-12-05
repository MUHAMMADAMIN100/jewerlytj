import {
  BarChart3,
  Ellipsis,
  Globe,
  HandCoins,
  Moon,
  PackageSearch,
  PackageX,
  Receipt,
  ScanLine,
  Settings,
  Sun,
  TruckIcon,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { cn } from '@/shared/lib/cn';
import { useTranslation, type TranslationKey } from '@/shared/lib/i18n';
import { useThemeStore } from '@/shared/lib/theme';
import { Avatar, BrandMark, Dialog } from '@/shared/ui';
import { useAuthStore } from '@/entities/auth/model';
import { useOutOfStockCount } from '@/entities/product/api';
import { PhotoViewer } from '@/entities/product/PhotoViewer';
import { usePhotoViewerStore } from '@/entities/product/photo-viewer';
import { useCartCount } from '@/features/cart/model';
import { useIsConnected } from './connection-store';
import { splitMobileNav } from './mobile-nav';
import { useRealtimeSync } from './use-realtime-sync';

interface NavItem {
  to: string;
  labelKey: TranslationKey;
  /** Короче — для нижней панели телефона, где на подпись 70 px. */
  shortLabelKey?: TranslationKey;
  icon: typeof ScanLine;
  ownerOnly?: boolean;
}

const OUT_OF_STOCK = '/out-of-stock';

/** Сколько товаров нет в наличии — красное число у пункта меню. */
function OutOfStockBadge({ count }: { count: number | undefined }) {
  if (!count) return null;
  return (
    <span className="ml-auto min-w-6 rounded-full bg-danger-soft px-1.5 py-0.5 text-center text-xs font-bold leading-none text-danger nums">
      {count}
    </span>
  );
}

/** Боковое меню компьютера. Порядок вкладок телефона — в mobile-nav. */
const NAV: NavItem[] = [
  { to: '/', labelKey: 'navSale', icon: ScanLine },
  { to: '/products', labelKey: 'navProducts', icon: PackageSearch },
  // Чего нет в наличии: видят оба и приходуют прямо оттуда. Рядом — сколько.
  { to: OUT_OF_STOCK, labelKey: 'navOutOfStock', icon: PackageX },
  { to: '/sales', labelKey: 'navSales', icon: Receipt },
  { to: '/debts', labelKey: 'navDebts', icon: HandCoins },
  // Приход вносит и кассир: с закупочной ценой из накладной.
  { to: '/purchases', labelKey: 'navPurchases', icon: TruckIcon },
  // Расходы записывает и кассир: то, что выдал из кассы.
  { to: '/expenses', labelKey: 'navExpenses', icon: Wallet },
  { to: '/reports', labelKey: 'navReports', icon: BarChart3, ownerOnly: true },
  // Заказы видит и кассир: он вносит их и продаёт.
  { to: '/orders', labelKey: 'navOrders', shortLabelKey: 'navOrdersShort', icon: Globe },
  { to: '/settings', labelKey: 'navSettings', icon: Settings, ownerOnly: true },
];

/**
 * Сколько связь должна отсутствовать, прежде чем кассир увидит предупреждение.
 *
 * Мобильная сеть и переподключение сокета моргают на секунду-две; плашка на
 * каждое такое моргание приучила бы не обращать на неё внимания.
 */
const OFFLINE_NOTICE_DELAY_MS = 3000;

/**
 * Предупреждение об обрыве связи.
 *
 * Небольшая плашка сверху по центру, а не красная полоса во всю ширину: она
 * заметна, но не перекрывает кассу. Появляется, только если связи нет дольше
 * трёх секунд.
 */
function OfflineBanner() {
  const connected = useIsConnected();
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (connected) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), OFFLINE_NOTICE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [connected]);

  if (!visible) return null;

  return (
    <div
      role="alert"
      className={cn(
        'fixed left-1/2 top-[calc(0.75rem+env(safe-area-inset-top,0px))] z-40 -translate-x-1/2',
        'flex w-max max-w-[calc(100vw-2rem)] items-center gap-3 rounded-full py-2 pl-3 pr-4',
        'border border-warning/40 bg-surface-raised text-text shadow-float',
        'animate-in-fade no-print',
      )}
    >
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning">
        <WifiOff className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 text-sm leading-snug">
        <span className="font-semibold">{t('offline')}</span>
        <span className="hidden text-text-muted sm:inline"> — {t('offlineHint')}</span>
      </span>
    </div>
  );
}

function ThemeToggle() {
  const theme = useThemeStore((state) => state.theme);
  const toggle = useThemeStore((state) => state.toggle);
  const { t } = useTranslation();

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={theme === 'dark' ? t('themeLight') : t('themeDark')}
      className={cn(
        'flex size-11 cursor-pointer items-center justify-center rounded-full',
        'text-text-muted transition-colors hover:bg-bg-subtle hover:text-text',
      )}
    >
      {theme === 'dark' ? <Sun className="size-5" /> : <Moon className="size-5" />}
    </button>
  );
}

export function AppLayout() {
  useRealtimeSync();

  const { t } = useTranslation();
  const user = useAuthStore((state) => state.user);
  const cartCount = useCartCount();
  const { data: outOfStock } = useOutOfStockCount();

  const items = NAV.filter((item) => !item.ownerOnly || user?.role === 'OWNER');
  const { tabs: mobileItems, more: moreItems } = splitMobileNav(items);
  const roleLabel = user?.role === 'OWNER' ? t('roleOwner') : t('roleCashier');
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  // «Смена» лежит под «Ещё» вместе с разделами — подсвечивается и она.
  const moreActive =
    moreItems.length > 0 &&
    (location.pathname.startsWith('/shift') ||
      moreItems.some((item) => location.pathname.startsWith(item.to)));

  // Окно со снимком товара общее и вместе со страницей само не исчезает:
  // переход в другой раздел (кнопка «Назад») и выход закрывают его.
  const closePhoto = usePhotoViewerStore((state) => state.close);
  useEffect(() => closePhoto, [location.pathname, closePhoto]);

  return (
    // Отступ сверху — на высоту строки телефона с часами: в установленном
    // приложении она лежит поверх экрана, и кнопки под ней не нажать.
    <div className="flex min-h-dvh flex-col bg-bg pt-inset lg:flex-row">
      {/* Боковая навигация на компьютере: на большом экране она всегда перед
          глазами и не отнимает место у корзины. Прокручивается страница
          целиком, поэтому панель закреплена высотой в экран — иначе она
          уезжала вверх вместе с длинными списками. На планшете с часами
          поверх экрана она начинается ниже них и на столько же короче. */}
      <aside
        className={cn(
          'hidden w-60 shrink-0 flex-col border-r border-border-base/70 bg-surface',
          'lg:sticky lg:top-[env(safe-area-inset-top,0px)] lg:flex lg:self-start',
          'lg:h-[calc(100dvh-env(safe-area-inset-top,0px))]',
          'no-print',
        )}
      >
        <div className="flex items-center gap-3 px-5 py-5">
          {/* Рядом со знаком — название магазина и подпись. */}
          <BrandMark className="size-11 shrink-0 drop-shadow-sm" title={t('appName')} />
          <span className="min-w-0">
            <span className="block font-logo text-sm font-semibold tracking-[0.2em] text-brand-text">
              JEWELRY.TJ
            </span>
            <span className="block text-[10px] font-semibold uppercase tracking-[0.3em] text-text-faint">
              {t('appTagline')}
            </span>
          </span>
        </div>

        <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cn(
                  'flex h-12 items-center gap-3 rounded-xl px-3 text-base font-medium transition-colors',
                  isActive
                    ? 'bg-brand-soft font-semibold text-brand-text'
                    : 'text-text-muted hover:bg-bg-subtle hover:text-text',
                )
              }
            >
              <item.icon className="size-5 shrink-0" aria-hidden />
              {t(item.labelKey)}
              {item.to === OUT_OF_STOCK && <OutOfStockBadge count={outOfStock?.count} />}
            </NavLink>
          ))}
        </nav>

        <div className="flex items-center justify-between gap-2 border-t border-border-base/70 px-3 py-3">
          <NavLink
            to="/shift"
            className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-bg-subtle"
          >
            <Avatar name={user?.fullName ?? '?'} className="size-9 rounded-full text-sm" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-text">
                {user?.fullName}
              </span>
              <span className="block text-xs text-text-faint">{roleLabel}</span>
            </span>
          </NavLink>
          <ThemeToggle />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineBanner />

        {/* Нижний отступ задаёт каждая страница сама: касса занимает экран
            целиком и считает высоту точно, остальным хватает pb-24. На
            телефоне с домашней полоской нижняя панель выше на её высоту —
            столько же добавляется здесь, иначе кнопки страниц в конце списка
            уходили под панель. */}
        <main className="min-h-0 flex-1 pb-[env(safe-area-inset-bottom,0px)] lg:pb-0">
          <Outlet />
        </main>

        {/* Нижняя навигация телефона: большой палец дотягивается до любой
            вкладки, не перехватывая телефон. */}
        <nav
          className={cn(
            // Стекло: содержимое просвечивает при прокрутке, и панель не
            // выглядит приклеенной плашкой.
            'glass fixed inset-x-0 bottom-0 z-30 flex border-t border-border-base/60 pb-inset',
            'lg:hidden no-print',
          )}
        >
          {mobileItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cn(
                  'relative flex min-h-16 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5',
                  'text-[11px] font-semibold transition-colors',
                  isActive ? 'text-brand-text' : 'text-text-faint',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'relative flex h-8 w-14 items-center justify-center rounded-full transition-colors',
                      isActive && 'bg-brand-soft',
                    )}
                  >
                    <item.icon className="size-6" aria-hidden />
                    {item.to === '/' && cartCount > 0 && (
                      <span
                        className={cn(
                          'absolute right-1 -top-1 flex min-w-4 items-center justify-center',
                          'rounded-full bg-pay-gradient px-1 text-[10px] font-bold text-on-pay shadow-glow-pay',
                        )}
                      >
                        {cartCount}
                      </span>
                    )}
                  </span>
                  <span className={cn(isActive && 'font-bold')}>
                    {t(item.shortLabelKey ?? item.labelKey)}
                  </span>
                </>
              )}
            </NavLink>
          ))}

          {moreItems.length > 0 && (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => setMoreOpen(true)}
              className={cn(
                'relative flex min-h-16 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5',
                'text-[11px] font-semibold transition-colors',
                moreActive ? 'text-brand-text' : 'text-text-faint',
              )}
            >
              <span
                className={cn(
                  'relative flex h-8 w-14 items-center justify-center rounded-full transition-colors',
                  moreActive && 'bg-brand-soft',
                )}
              >
                <Ellipsis className="size-6" aria-hidden />
              </span>
              <span className={cn(moreActive && 'font-bold')}>{t('navMore')}</span>
            </button>
          )}
        </nav>

        {/* Разделы, которым не хватило места в нижней панели. */}
        <Dialog open={moreOpen} onOpenChange={setMoreOpen} title={t('navMore')} size="sm">
          <nav className="flex flex-col gap-2 pb-2">
            {moreItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex h-14 items-center gap-3 rounded-2xl px-4 text-base font-semibold transition-colors',
                    isActive
                      ? 'bg-brand-soft text-brand-text'
                      : 'bg-bg-subtle text-text hover:bg-brand-soft',
                  )
                }
              >
                <item.icon className="size-5 shrink-0" aria-hidden />
                {t(item.labelKey)}
                {item.to === OUT_OF_STOCK && <OutOfStockBadge count={outOfStock?.count} />}
              </NavLink>
            ))}

            {/* Смена: на компьютере она под именем внизу боковой панели, а
                на телефоне иначе было бы не закрыть смену и не выйти. */}
            <div className="mt-1 border-t border-border-base/70 pt-3">
              <NavLink
                to="/shift"
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-16 items-center gap-3 rounded-2xl px-4 py-2 transition-colors',
                    isActive ? 'bg-brand-soft' : 'bg-bg-subtle hover:bg-brand-soft',
                  )
                }
              >
                <Avatar name={user?.fullName ?? '?'} className="size-10 rounded-full text-base" />
                <span className="min-w-0">
                  <span className="block text-base font-semibold text-text">
                    {t('navShift')}
                  </span>{' '}
                  <span className="block truncate text-sm text-text-muted">
                    {user?.fullName} · {roleLabel}
                  </span>
                </span>
              </NavLink>
            </div>
          </nav>
        </Dialog>
      </div>

      {/* Фото товара целиком — одно окно на все разделы. */}
      <PhotoViewer />
    </div>
  );
}
