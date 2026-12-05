import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  MapPin,
  MessageSquare,
  PackageCheck,
  Pencil,
  Phone,
  Printer,
  ReceiptText,
  ShoppingBag,
  Trash2,
  UserRound,
} from 'lucide-react';
import { formatMoney, type OrderDto, type SaleDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useTranslation, type TranslationKey } from '@/shared/lib/i18n';
import { Badge, Button, Dialog, Money, Skeleton, toast } from '@/shared/ui';
import { useCancelOrder, useOrder, useSellOrder } from '@/entities/order/api';
import { useSale } from '@/entities/sale/api';
import { useSettings } from '@/entities/settings/api';
import { useCurrentShift } from '@/entities/shift/api';
import { PaymentDialog, type PaymentResult } from '@/features/payment/PaymentDialog';
import { printReceipt, ReceiptView } from '@/features/receipt/ReceiptView';
import { SmsStatusLine } from '@/features/receipt/SmsStatusLine';

export const ORDER_STATUS_LABEL: Record<OrderDto['status'], TranslationKey> = {
  NEW: 'orderStatusNew',
  SOLD: 'orderStatusSold',
  CANCELED: 'orderStatusCanceled',
};

export const ORDER_STATUS_TONE: Record<OrderDto['status'], 'brand' | 'success' | 'neutral'> = {
  NEW: 'brand',
  SOLD: 'success',
  CANCELED: 'neutral',
};

const dateTime = (value: string) =>
  new Date(value).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/**
 * Заказ целиком: клиент, куда везти, товары и что с ним можно сделать.
 *
 * Новый заказ продаётся кнопкой «Продать» — то же окно оплаты, что на
 * кассе, с уже подставленным клиентом. Проданный показывает свой чек,
 * удалённый — кто и когда его удалил.
 */
export function OrderDetailsDialog({
  orderId,
  open,
  onOpenChange,
  onEdit,
  isOwner,
}: {
  orderId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (order: OrderDto) => void;
  isOwner: boolean;
}) {
  const { t } = useTranslation();
  const { data: order, isLoading } = useOrder(orderId);
  const { data: shift } = useCurrentShift();
  const sellOrder = useSellOrder();
  const cancelOrder = useCancelOrder();

  const [paymentOpen, setPaymentOpen] = useState(false);
  /** Идентификатор будущего чека: повтор после обрыва связи не продаст дважды. */
  const [saleId, setSaleId] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [soldSale, setSoldSale] = useState<SaleDto | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  function startSale() {
    setSaleId(crypto.randomUUID());
    setPaymentOpen(true);
  }

  async function handlePayment(result: PaymentResult) {
    if (!order || !saleId) return;
    try {
      const sale = await sellOrder.mutateAsync({
        id: order.id,
        input: {
          id: saleId,
          payments: result.payments.map((payment) => ({
            method: payment.method,
            amount: payment.amount,
            ...(payment.channelId ? { channelId: payment.channelId } : {}),
          })),
          ...(result.cashReceived !== undefined ? { cashReceived: result.cashReceived } : {}),
          ...(result.customer ? { customer: result.customer } : {}),
          ...(result.sms ? { sms: result.sms } : {}),
        },
      });
      setPaymentOpen(false);
      // Подтверждение — окно «Продажа проведена» с чеком: всплывающее
      // сообщение внизу закрыло бы в нём кнопку печати.
      setSoldSale(sale);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  async function handleCancel() {
    if (!order) return;
    try {
      const canceled = await cancelOrder.mutateAsync(order.id);
      setConfirmOpen(false);
      toast.success(`${t('orderNumber')} ${canceled.number} — ${t('orderDeletedToast')}`);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={onOpenChange}
        title={order ? `${t('orderNumber')} ${order.number}` : t('orders')}
        size="md"
        footer={
          order ? (
            <OrderActions
              order={order}
              shiftOpen={Boolean(shift)}
              isOwner={isOwner}
              onSell={startSale}
              onEdit={() => onEdit(order)}
              onDelete={() => setConfirmOpen(true)}
              onOpenReceipt={() => setReceiptOpen(true)}
            />
          ) : undefined
        }
      >
        {isLoading || !order ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-40 w-full rounded-2xl" />
          </div>
        ) : (
          <OrderBody order={order} />
        )}
      </Dialog>

      {order && (
        <PaymentDialog
          open={paymentOpen}
          onOpenChange={setPaymentOpen}
          total={order.total}
          pending={sellOrder.isPending}
          initialCustomer={{ name: order.customerName, phone: order.customerPhone }}
          onConfirm={(result) => void handlePayment(result)}
        />
      )}

      {order && (
        <Dialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title={`${t('deleteOrder')} № ${order.number}?`}
          size="sm"
          centered
          footer={
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" size="lg" block onClick={() => setConfirmOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                size="lg"
                block
                loading={cancelOrder.isPending}
                onClick={() => void handleCancel()}
                data-testid="confirm-cancel-order"
              >
                <Trash2 />
                {t('delete')}
              </Button>
            </div>
          }
        >
          <div className="flex flex-col gap-3" data-testid="confirm-cancel-order-dialog">
            <div className="flex items-baseline justify-between gap-3 rounded-2xl border border-border-base bg-bg/70 px-4 py-3">
              <span className="text-sm text-text-muted">{order.customerName}</span>
              <Money value={order.total} size="lg" currency />
            </div>
            <p className="text-sm text-text-muted">{t('deleteOrderHint')}</p>
          </div>
        </Dialog>
      )}

      <SoldReceiptDialog
        sale={soldSale}
        onClose={() => setSoldSale(null)}
        title={t('saleCompleted')}
      />

      {order?.sale && (
        <ReceiptOfOrder saleId={order.sale.id} open={receiptOpen} onOpenChange={setReceiptOpen} />
      )}
    </>
  );
}

function OrderBody({ order }: { order: OrderDto }) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-4" data-testid="order-details">
      <div className="flex flex-wrap items-center gap-2 text-sm text-text-muted">
        <Badge tone={ORDER_STATUS_TONE[order.status]}>{t(ORDER_STATUS_LABEL[order.status])}</Badge>
        <span className="nums">{dateTime(order.createdAt)}</span>
        <span>
          · {t('orderCreatedBy')}: {order.createdByName}
        </span>
      </div>

      {order.status === 'NEW' && (
        <p
          className="flex items-center gap-2 rounded-2xl bg-brand-soft px-4 py-3 text-sm font-semibold text-brand-text"
          data-testid="order-reserved"
        >
          <PackageCheck className="size-4 shrink-0" aria-hidden />
          {t('orderReservedNote')}
        </p>
      )}

      {order.status === 'CANCELED' && order.canceledAt && (
        <p className="rounded-2xl border border-border-base bg-bg/70 px-4 py-3 text-sm text-text-muted">
          {t('orderStatusCanceled')} {dateTime(order.canceledAt)}
          {order.canceledByName && ` · ${t('receiptCanceledBy')}: ${order.canceledByName}`}
        </p>
      )}

      {/* Клиент: имя, телефон ссылкой для звонка, адрес и комментарий. */}
      <div className="flex flex-col gap-2 rounded-2xl border border-border-base bg-surface px-4 py-3">
        <p className="flex items-center gap-2 text-[15px] font-semibold text-text">
          <UserRound className="size-4 shrink-0 text-text-faint" aria-hidden />
          {order.customerName}
        </p>
        <a
          href={`tel:${order.customerPhone.replace(/[^\d+]/g, '')}`}
          className="flex w-fit items-center gap-2 text-sm font-semibold text-brand-text underline-offset-2 nums hover:underline"
        >
          <Phone className="size-4 shrink-0" aria-hidden />
          {order.customerPhone}
        </a>
        {order.address && (
          <p className="flex items-start gap-2 text-sm text-text">
            <MapPin className="mt-0.5 size-4 shrink-0 text-text-faint" aria-hidden />
            {order.address}
          </p>
        )}
        {order.comment && (
          <p className="flex items-start gap-2 text-sm text-text-muted">
            <MessageSquare className="mt-0.5 size-4 shrink-0 text-text-faint" aria-hidden />
            {order.comment}
          </p>
        )}
      </div>

      <ul className="flex flex-col divide-y divide-border-base rounded-2xl border border-border-base bg-surface">
        {order.items.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-medium text-text">
                {item.nameRu}
              </span>
              <span className="block text-xs text-text-muted nums">
                {formatMoney(item.unitPrice)} × {item.quantity}
                {item.discount > 0 && ` − ${formatMoney(item.discount)}`}
              </span>
            </span>
            <Money value={item.total} size="md" className="font-semibold" />
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-1 rounded-2xl border border-border-base bg-bg/70 px-4 py-3">
        {order.discount > 0 && (
          <>
            <div className="flex justify-between text-sm text-text-muted">
              <span>{t('subtotal')}</span>
              <Money value={order.subtotal} size="sm" tone="muted" />
            </div>
            <div className="flex justify-between text-sm text-text-muted">
              <span>{t('discount')}</span>
              <Money value={-order.discount} size="sm" tone="danger" />
            </div>
          </>
        )}
        <div className="flex items-baseline justify-between">
          <span className="text-base font-semibold text-text">{t('total')}</span>
          <Money value={order.total} size="xl" currency />
        </div>
      </div>

      {order.status === 'SOLD' && <p className="text-sm text-text-muted">{t('orderSoldHint')}</p>}
    </div>
  );
}

function OrderActions({
  order,
  shiftOpen,
  isOwner,
  onSell,
  onEdit,
  onDelete,
  onOpenReceipt,
}: {
  order: OrderDto;
  shiftOpen: boolean;
  isOwner: boolean;
  onSell: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onOpenReceipt: () => void;
}) {
  const { t } = useTranslation();

  if (order.status === 'SOLD') {
    return order.sale ? (
      <Button variant="secondary" size="lg" block onClick={onOpenReceipt}>
        <ReceiptText />
        {t('orderOpenReceipt')} · {t('receiptNumber')} {order.sale.number}
      </Button>
    ) : null;
  }
  if (order.status === 'CANCELED') return null;

  return (
    <div className="flex flex-col gap-3">
      {shiftOpen ? (
        <Button variant="pay" size="xl" block onClick={onSell} data-testid="order-sell">
          <ShoppingBag />
          {t('orderSell')} · {formatMoney(order.total, { withCurrency: true })}
        </Button>
      ) : (
        <div className="flex flex-col gap-2 rounded-2xl bg-warning-soft px-4 py-3 text-sm">
          <span className="font-semibold text-warning">{t('orderNeedsShift')}</span>
          <Button asChild variant="secondary" size="md">
            <Link to="/shift">{t('shiftOpen')}</Link>
          </Button>
        </div>
      )}
      <div className={cn('grid gap-3', isOwner ? 'grid-cols-2' : 'grid-cols-1')}>
        <Button variant="secondary" size="lg" block onClick={onEdit} data-testid="order-edit">
          <Pencil />
          {t('edit')}
        </Button>
        {isOwner && (
          <Button
            variant="ghost"
            size="lg"
            block
            onClick={onDelete}
            className="text-danger hover:bg-danger-soft hover:text-danger"
            data-testid="order-delete"
          >
            <Trash2 />
            {t('delete')}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Чек только что проданного заказа: сдача, долг, смс и печать. */
function SoldReceiptDialog({
  sale,
  onClose,
  title,
}: {
  sale: SaleDto | null;
  onClose: () => void;
  title: string;
}) {
  const { t } = useTranslation();
  const { data: settings } = useSettings();
  const { data: fresh } = useSale(sale?.sms ? sale.id : null);

  if (!sale) return null;
  const current = fresh ?? sale;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      size="sm"
      footer={
        <div className="flex gap-3">
          <Button variant="secondary" size="lg" block onClick={() => printReceipt()}>
            <Printer />
            {t('print')}
          </Button>
          <Button variant="primary" size="lg" block onClick={onClose}>
            {t('close')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4" data-testid="order-sold">
        {current.changeGiven !== null && current.changeGiven > 0 && (
          <div className="flex items-baseline justify-between rounded-2xl bg-success-soft px-4 py-3">
            <span className="text-base font-semibold text-success">{t('change')}</span>
            <Money value={current.changeGiven} size="xl" tone="success" />
          </div>
        )}
        {current.sms && <SmsStatusLine sms={current.sms} />}
        <div className="overflow-hidden rounded-2xl border border-border-base shadow-card">
          <ReceiptView sale={current} settings={settings} />
        </div>
      </div>
    </Dialog>
  );
}

/** Чек проданного заказа — открывается из карточки заказа. */
function ReceiptOfOrder({
  saleId,
  open,
  onOpenChange,
}: {
  saleId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const { data: settings } = useSettings();
  const { data: sale } = useSale(open ? saleId : null);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={sale ? `${t('receiptNumber')} ${sale.number}` : t('receiptNumber')}
      size="sm"
      footer={
        <Button variant="secondary" size="lg" block onClick={() => printReceipt()}>
          <Printer />
          {t('print')}
        </Button>
      }
    >
      {sale ? (
        <div className="flex flex-col gap-3">
          <div className="overflow-hidden rounded-2xl border border-border-base shadow-card">
            <ReceiptView sale={sale} settings={settings} />
          </div>
          {sale.sms && <SmsStatusLine sms={sale.sms} />}
        </div>
      ) : (
        <Skeleton className="h-72 w-full rounded-2xl" />
      )}
    </Dialog>
  );
}
