import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Globe, Plus } from 'lucide-react';
import type { OrderDto, OrderStatus } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { countLabel } from '@/shared/lib/plural';
import { PAGE_SIZE, usePageNumber } from '@/shared/lib/use-page';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Money,
  Pagination,
  SearchField,
  SegmentedControl,
  Skeleton,
} from '@/shared/ui';
import { useIsOwner } from '@/entities/auth/model';
import { useOrders } from '@/entities/order/api';
import { ReceiptThumb } from '@/features/receipt/ReceiptThumb';
import { OrderDetailsDialog, ORDER_STATUS_LABEL, ORDER_STATUS_TONE } from './OrderDetailsDialog';
import { OrderEditorDialog } from './OrderEditorDialog';

/**
 * Заказы с сайта.
 *
 * Сверху — вкладки «Новые», «Проданные», «Удалённые» со счётчиками и поиск
 * по имени, телефону или номеру. Строка открывает заказ: там его продают,
 * меняют или удаляют. Новый заказ сразу бронирует товар на складе.
 */
export default function OrdersPage() {
  const { t, language } = useTranslation();
  const isOwner = useIsOwner();

  // Вкладка может прийти из адреса: карточка отчёта ведёт в «Проданные».
  const [params] = useSearchParams();
  const [status, setStatus] = useState<OrderStatus>(() => {
    const fromUrl = params.get('status');
    return fromUrl === 'SOLD' || fromUrl === 'CANCELED' ? fromUrl : 'NEW';
  });
  const [rawSearch, setRawSearch] = useState('');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  /** Окно заказа: новый (null) или правка существующего. */
  const [editing, setEditing] = useState<{ order: OrderDto | null } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(rawSearch.trim()), 200);
    return () => clearTimeout(timer);
  }, [rawSearch]);

  const [page, setPage] = usePageNumber(`${status}|${search}`);
  const { data, isLoading, isPlaceholderData } = useOrders(status, search, page);
  const orders = data?.items ?? [];
  const counts = data?.counts;
  const stale = rawSearch.trim() !== search || isPlaceholderData;

  const tab = (value: OrderStatus, label: string) => ({
    value,
    label: (
      <span className="inline-flex items-center gap-1.5">
        {label}
        {counts && counts[value] > 0 && (
          <span className="rounded-full bg-bg-subtle px-1.5 text-xs font-bold nums text-text-muted">
            {counts[value]}
          </span>
        )}
      </span>
    ),
  });

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-inset z-10 bg-surface border-b border-border-base px-4 pt-4 pb-3 lg:px-6 lg:pt-6">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h1 className="title-display text-[2rem] text-text lg:text-[2.5rem]">
            {t('orders')}
          </h1>
          <Button
            variant="primary"
            size="md"
            aria-label={t('newOrder')}
            onClick={() => setEditing({ order: null })}
            data-testid="new-order"
          >
            <Plus />
            <span className="hidden sm:inline">{t('newOrder')}</span>
          </Button>
        </div>

        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchField
            value={rawSearch}
            onValueChange={setRawSearch}
            placeholder={t('orderSearch')}
            aria-label={t('orderSearch')}
            className="md:flex-1"
          />
          <SegmentedControl
            size="sm"
            className="md:w-auto md:min-w-[26rem]"
            value={status}
            onChange={setStatus}
            options={[
              tab('NEW', t('orderTabNew')),
              tab('SOLD', t('orderTabSold')),
              tab('CANCELED', t('orderTabCanceled')),
            ]}
          />
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 p-4 pb-24 lg:p-6">
        {data && data.total > 0 && (
          <p className="text-sm text-text-muted" data-testid="orders-found">
            {countLabel(data.total, language, {
              ru: ['заказ', 'заказа', 'заказов'],
              tj: t('orderCount'),
            })}
          </p>
        )}

        {isLoading ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-20 w-full rounded-2xl" />
            ))}
          </div>
        ) : orders.length === 0 ? (
          <EmptyState
            icon={<Globe />}
            title={search || status !== 'NEW' ? t('nothingFound') : t('noOrders')}
            hint={search || status !== 'NEW' ? undefined : t('noOrdersHint')}
            action={
              !search && status === 'NEW' ? (
                <Button variant="primary" size="lg" onClick={() => setEditing({ order: null })}>
                  <Plus />
                  {t('newOrder')}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul
            aria-busy={stale}
            className={cn(
              'stagger flex flex-col gap-3 transition-opacity duration-150',
              stale && 'pointer-events-none opacity-40',
            )}
          >
            {orders.map((order) => (
              <li key={order.id}>
                <OrderRow order={order} onOpen={() => setOpenId(order.id)} />
              </li>
            ))}
          </ul>
        )}

        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={data?.total ?? 0}
          onPageChange={setPage}
        />
      </div>

      <OrderDetailsDialog
        orderId={openId}
        open={openId !== null}
        onOpenChange={(open) => !open && setOpenId(null)}
        isOwner={isOwner}
        onEdit={(order) => setEditing({ order })}
      />

      <OrderEditorDialog
        open={editing !== null}
        order={editing?.order ?? null}
        onOpenChange={(open) => !open && setEditing(null)}
        onSaved={(order) => {
          setEditing(null);
          // Сохранённый заказ сразу открывается: его можно тут же продать.
          setStatus('NEW');
          setOpenId(order.id);
        }}
      />
    </div>
  );
}

function OrderRow({ order, onOpen }: { order: OrderDto; onOpen: () => void }) {
  const { t } = useTranslation();
  const pieces = order.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full cursor-pointer text-left"
      data-testid="order-row"
    >
      <Card
        className={cn(
          'flex items-center gap-3 px-4 py-3 transition-all hover:border-brand-2/45 hover:shadow-raised',
          order.status === 'CANCELED' && 'opacity-60',
        )}
      >
        {/* Фото самого дорогого товара заказа. Без фото — значок сайта. */}
        <ReceiptThumb
          photoId={order.coverPhotoId}
          extra={order.items.length - 1}
          muted={order.status === 'CANCELED'}
          icon={<Globe className="size-5" aria-hidden />}
          iconClassName={
            order.status === 'SOLD'
              ? 'bg-success-soft text-success'
              : order.status === 'CANCELED'
                ? 'bg-bg-subtle text-text-faint'
                : 'bg-brand-soft text-brand-text'
          }
        />

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-bold text-text">
            {t('orderNumber')} {order.number}
            {order.status !== 'NEW' && (
              <Badge tone={ORDER_STATUS_TONE[order.status]}>
                {t(ORDER_STATUS_LABEL[order.status])}
              </Badge>
            )}
          </span>
          <span className="block truncate text-sm font-medium text-text">{order.customerName}</span>
          <span className="block truncate text-xs text-text-faint nums">
            {order.customerPhone}
            {' · '}
            {new Date(order.createdAt).toLocaleString('ru-RU', {
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            })}
            {' · '}
            {pieces} {t('pieces')}
            {order.sale && ` · ${t('receiptNumber')} ${order.sale.number}`}
            {order.status === 'CANCELED' &&
              order.canceledByName &&
              ` · ${t('receiptCanceledBy')}: ${order.canceledByName}`}
          </span>
        </span>

        <Money
          value={order.total}
          size="lg"
          className={cn('shrink-0', order.status === 'CANCELED' && 'line-through')}
        />
      </Card>
    </button>
  );
}
