import {
  BarChart3,
  Ellipsis,
  Globe,
  HandCoins,
  PackageSearch,
  PackageX,
  Receipt,
  ScanLine,
  Settings,
  TruckIcon,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { cn } from '@/shared/lib/cn';
import { useTranslation, type TranslationKey } from '@/shared/lib/i18n';
import { useSlidingIndicator } from '@/shared/lib/use-sliding-indicator';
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
    <span className="relative ml-auto min-w-6 rounded-full bg-danger-soft px-1.5 py-0.5 text-center text-xs font-bold leading-none text-danger nums">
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
        'animate-dialog-in no-print',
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

  // Белый «лоток» под выбранным разделом переезжает от пункта к пункту.
  const sideNavRef = useRef<HTMLElement>(null);
  const side = useSlidingIndicator(sideNavRef, '[aria-current="page"]', location.pathname);
  const bottomNavRef = useRef<HTMLElement>(null);
  const bottom = useSlidingIndicator(
    bottomNavRef,
    '[data-nav-pill][data-nav-active="true"]',
    `${location.pathname}:${moreActive}`,
  );
  // Раздел, а не полный путь: подразделы настроек сменяются без анимации
  // страницы целиком.
  const section = location.pathname.split('/')[1] ?? '';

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
          'hidden w-64 shrink-0 flex-col border-r border-border-base bg-rail',
          'lg:sticky lg:top-[env(safe-area-inset-top,0px)] lg:flex lg:self-start',
          'lg:h-[calc(100dvh-env(safe-area-inset-top,0px))]',
          'no-print',
        )}
      >
        <div className="flex items-center gap-3 px-5 pt-6 pb-5">
          {/* Рядом со знаком — название магазина антиквой и подпись. */}
          <BrandMark className="size-11 shrink-0 drop-shadow-[0_4px_10px_oklch(50%_0.06_75/0.18)]" title={t('appName')} />
          <span className="min-w-0">
            <span className="block font-logo text-[15px] font-medium tracking-[0.22em] text-text">
              JEWELRY.TJ
            </span>
            <span className="block text-xs text-text-faint">{t('appTagline')}</span>
          </span>
        </div>

        <nav
          ref={sideNavRef}
          className="relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pb-3"
        >
          {/* Лоток под выбранным разделом: белый, с кромкой шампанского. */}
          {side.box && (
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute left-3 right-3 rounded-full border border-border-base bg-surface shadow-card',
                side.ready && 'transition-[top] duration-500 ease-[var(--ease-spring)]',
              )}
              style={{ top: side.box.top, height: side.box.height }}
            />
          )}
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cn(
                  'group relative flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[15px] transition-colors duration-200',
                  isActive
                    ? 'font-semibold text-text'
                    : 'font-medium text-text-muted hover:bg-surface/60 hover:text-text',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <item.icon
                    className={cn(
                      'relative size-[1.15rem] shrink-0 transition-colors',
                      isActive ? 'text-brand-text' : 'text-text-faint group-hover:text-text-muted',
                    )}
                    strokeWidth={1.75}
                    aria-hidden
                  />
                  <span className="relative">{t(item.labelKey)}</span>
                  {item.to === OUT_OF_STOCK && <OutOfStockBadge count={outOfStock?.count} />}
                  {/* Ромбик огранки у выбранного пункта. */}
                  {isActive && item.to !== OUT_OF_STOCK && (
                    <span
                      aria-hidden
                      className="relative ml-auto size-1.5 rotate-45 rounded-[1px] bg-brand-gradient animate-seal"
                    />
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-border-base px-3 py-3">
          <NavLink
            to="/shift"
            className={({ isActive }) =>
              cn(
                'flex min-w-0 items-center gap-3 rounded-2xl px-2 py-2 transition-colors',
                isActive ? 'bg-surface shadow-card' : 'hover:bg-surface/60',
              )
            }
          >
            <Avatar name={user?.fullName ?? '?'} className="size-9 rounded-full text-sm ring-gold" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-text">
                {user?.fullName}
              </span>
              <span className="block text-xs text-text-faint">{roleLabel}</span>
            </span>
          </NavLink>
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
          {/* Смена раздела: содержимое мягко поднимается на место. */}
          <div key={section} className="animate-page">
            <Outlet />
          </div>
        </main>

        {/* Нижняя навигация телефона: большой палец дотягивается до любой
            вкладки, не перехватывая телефон. */}
        <nav
          ref={bottomNavRef}
          className={cn(
            // Непрозрачный белый лоток: подписи панели не смешиваются с
            // прокручиваемым под ней списком.
            'fixed inset-x-0 bottom-0 z-30 flex border-t border-border-base bg-surface pb-inset',
            'lg:hidden no-print',
          )}
        >
          {/* Подложка выбранной вкладки переезжает к новой. */}
          {bottom.box && (
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute rounded-full bg-satin hairline-gold',
                bottom.ready && 'transition-[left] duration-500 ease-[var(--ease-spring)]',
              )}
              style={{
                left: bottom.box.left,
                top: bottom.box.top,
                width: bottom.box.width,
                height: bottom.box.height,
              }}
            />
          )}
          {mobileItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cn(
                  'relative flex min-h-16 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5',
                  'text-[11px] font-semibold transition-colors duration-200',
                  // Открытый раздел — старым золотом: и значок, и подпись.
                  isActive ? 'text-brand-text' : 'text-text-faint',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    data-nav-pill
                    data-nav-active={isActive}
                    className="relative flex h-8 w-14 items-center justify-center rounded-full"
                  >
                    <item.icon
                      className="size-6 transition-colors"
                      strokeWidth={isActive ? 2 : 1.75}
                      aria-hidden
                    />
                    {item.to === '/' && cartCount > 0 && (
                      <span
                        className={cn(
                          'absolute right-1 -top-1 flex min-w-4 items-center justify-center',
                          // Графит, не золото: золотая на кассе только «Оплатить».
                          'rounded-full bg-ink px-1 text-[10px] font-bold text-on-ink',
                          // Счётчик «подпрыгивает», когда товар лёг в корзину.
                          'animate-pop',
                        )}
                        key={cartCount}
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
                'text-[11px] font-semibold transition-colors duration-200',
                moreActive ? 'text-brand-text' : 'text-text-faint',
              )}
            >
              <span
                data-nav-pill
                data-nav-active={moreActive}
                className="relative flex h-8 w-14 items-center justify-center rounded-full"
              >
                <Ellipsis className="size-6" aria-hidden />
              </span>
              <span className={cn(moreActive && 'font-bold')}>{t('navMore')}</span>
            </button>
          )}
        </nav>

        {/* Разделы, которым не хватило места в нижней панели. */}
        <Dialog open={moreOpen} onOpenChange={setMoreOpen} title={t('navMore')} size="sm">
          <nav className="stagger flex flex-col gap-2 pb-2">
            {moreItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex h-14 items-center gap-3 rounded-2xl border px-4 text-base font-semibold transition-colors',
                    isActive
                      ? 'border-brand-2/40 bg-satin text-text'
                      : 'border-border-base bg-surface text-text hover:border-border-strong',
                  )
                }
              >
                <item.icon className="size-5 shrink-0 text-brand-text" strokeWidth={1.75} aria-hidden />
                {t(item.labelKey)}
                {item.to === OUT_OF_STOCK && <OutOfStockBadge count={outOfStock?.count} />}
              </NavLink>
            ))}

            {/* Смена: на компьютере она под именем внизу боковой панели, а
                на телефоне иначе было бы не закрыть смену и не выйти. */}
            <div className="mt-1 border-t border-border-base pt-3">
              <NavLink
                to="/shift"
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-16 items-center gap-3 rounded-2xl border px-4 py-2 transition-colors',
                    isActive
                      ? 'border-brand-2/40 bg-satin'
                      : 'border-border-base bg-surface hover:border-border-strong',
                  )
                }
              >
                <Avatar name={user?.fullName ?? '?'} className="size-10 rounded-full text-base ring-gold" />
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
