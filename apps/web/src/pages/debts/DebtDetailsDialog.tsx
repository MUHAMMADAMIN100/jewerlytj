import { useState, type ReactNode } from 'react';
import { CalendarClock, HandCoins, Phone, Receipt, StickyNote } from 'lucide-react';
import type { DebtDto, DebtStatus } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { pickName, useTranslation, type TranslationKey } from '@/shared/lib/i18n';
import { formatLocalDate } from '@/shared/lib/local-date';
import { Avatar, Badge, Button, Dialog, Money, Skeleton } from '@/shared/ui';
import { useDebt } from '@/entities/debt/api';
import { PaymentLabel } from '@/features/payment/PaymentLabel';
import { RepayDialog } from './RepayDialog';

export const STATUS_LABEL: Record<DebtStatus, TranslationKey> = {
  OPEN: 'debtStatusOpen',
  OVERDUE: 'debtStatusOverdue',
  PAID: 'debtStatusPaid',
  CANCELED: 'debtStatusCanceled',
};

export const STATUS_TONE: Record<DebtStatus, 'warning' | 'danger' | 'success' | 'neutral'> = {
  OPEN: 'warning',
  OVERDUE: 'danger',
  PAID: 'success',
  // Чек удалён — долга больше нет, но и денег за него не приносили.
  CANCELED: 'neutral',
};

/** Дата и время по-русски: «22.09.2026, 13:57». */
export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function Line({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="text-sm text-text-muted">{label}</span>
      <span className="text-right text-text">{children}</span>
    </div>
  );
}

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-text-muted [&_svg]:size-4">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * Всё о долге: кто, что и когда купил, сколько осталось и как гасили.
 *
 * Из списка окно открывается сразу со строкой, которая уже знает главное, а
 * товары и история погашений догружаются следом. Из чека в истории продаж
 * известен только идентификатор — тогда окно ждёт карточку целиком.
 */
export function DebtDetailsDialog({
  debtId,
  summary = null,
  open,
  onOpenChange,
}: {
  debtId: string | null;
  summary?: DebtDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const { data: details } = useDebt(open ? debtId : null);
  const [repayOpen, setRepayOpen] = useState(false);

  // Свежие данные — из карточки, как только она пришла: после погашения
  // строка списка может ещё не успеть обновиться.
  const debt: DebtDto | null = details ?? summary;
  const canRepay = debt !== null && debt.remaining > 0;

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={onOpenChange}
        title={t('receiptDebt')}
        size="md"
        centered
        footer={
          canRepay ? (
            <Button variant="pay" size="lg" block onClick={() => setRepayOpen(true)}>
              <HandCoins />
              {t('repay')}
            </Button>
          ) : undefined
        }
      >
        {!debt ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            <Skeleton className="h-12 w-full rounded-2xl" />
            <Skeleton className="h-40 w-full rounded-2xl" />
          </div>
        ) : (
          <div className="flex flex-col gap-5" data-testid="debt-details">
            {/* Кто должен — и сразу позвонить. */}
            <div className="flex items-center gap-3">
              <Avatar name={debt.customerName} className="size-12 rounded-full text-lg" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-lg font-bold text-text">
                  <span className="truncate">{debt.customerName}</span>
                  <Badge tone={STATUS_TONE[debt.status]}>{t(STATUS_LABEL[debt.status])}</Badge>
                </p>
                <a
                  href={`tel:${debt.customerPhone.replace(/[^\d+]/g, '')}`}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-text underline-offset-2 hover:underline"
                  aria-label={`${t('callCustomer')}: ${debt.customerPhone}`}
                >
                  <Phone className="size-4" aria-hidden />
                  {debt.customerPhone}
                </a>
              </div>
            </div>

            {debt.note && (
              <p className="flex gap-2 rounded-2xl border border-border-base bg-bg/70 px-4 py-3 text-sm text-text">
                <StickyNote className="mt-0.5 size-4 shrink-0 text-text-muted" aria-hidden />
                {debt.note}
              </p>
            )}

            {/* Главное число — остаток, под ним откуда он взялся. */}
            <div className="rounded-2xl border border-border-base bg-surface px-4 py-3 shadow-card">
              <div className="flex items-baseline justify-between gap-3 border-b border-border-base pb-3">
                <span className="text-base font-semibold text-text">{t('debtRemaining')}</span>
                <Money
                  value={debt.remaining}
                  size="xl"
                  tone={debt.remaining > 0 ? 'danger' : 'success'}
                />
              </div>
              <div className="pt-2">
                <Line label={t('debtSaleTotal')}>
                  <Money value={debt.saleTotal} />
                </Line>
                {debt.prepaid > 0 && (
                  <Line label={t('debtPrepaid')}>
                    <Money value={debt.prepaid} />
                  </Line>
                )}
                <Line label={t('debtTaken')}>
                  <Money value={debt.amount} />
                </Line>
                <Line label={t('debtPaid')}>
                  <Money value={debt.paid} tone={debt.paid > 0 ? 'success' : 'default'} />
                </Line>
                {debt.writtenOff > 0 && (
                  <Line label={t('debtWrittenOff')}>
                    <Money value={debt.writtenOff} />
                  </Line>
                )}
                <Line label={t('debtDue')}>
                  <span
                    className={cn(
                      'text-sm font-semibold',
                      debt.status === 'OVERDUE' ? 'text-danger' : 'text-text',
                    )}
                  >
                    {debt.dueDate ? formatLocalDate(debt.dueDate) : t('debtNoDue')}
                  </span>
                </Line>
              </div>
            </div>

            <Section title={t('debtPurchase')} icon={<Receipt />}>
              <div className="rounded-2xl border border-border-base bg-bg/70 px-4 py-3">
                <Line label={t('receiptNumber')}>
                  <span className="text-sm font-semibold">{debt.saleNumber}</span>
                </Line>
                <Line label={t('debtDate')}>
                  <span className="text-sm font-semibold nums">{dateTime(debt.createdAt)}</span>
                </Line>
                <Line label={t('debtCashier')}>
                  <span className="text-sm font-semibold">{debt.cashierName}</span>
                </Line>
              </div>
            </Section>

            <Section title={t('debtItems')} icon={<HandCoins />}>
              {!details ? (
                <Skeleton className="h-24 w-full rounded-2xl" />
              ) : (
                <ul className="divide-y divide-border-base rounded-2xl border border-border-base">
                  {details.items.map((item) => (
                    <li key={item.id} className="flex items-start justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold text-text">{pickName(item)}</p>
                        <p className="text-xs text-text-muted nums">
                          <Money value={item.unitPrice} size="sm" tone="muted" /> × {item.quantity}{' '}
                          {t('pieces')}
                          {item.returnedQuantity > 0 &&
                            ` · ${t('returnGoods')}: ${item.returnedQuantity} ${t('pieces')}`}
                        </p>
                      </div>
                      <Money value={item.total} className="font-semibold" />
                    </li>
                  ))}
                </ul>
              )}
              {details && details.salePayments.length > 0 && (
                <div className="px-1">
                  {details.salePayments.map((payment) => (
                    <Line
                      key={`${payment.method}:${payment.channelId ?? ''}`}
                      label={<PaymentLabel payment={payment} />}
                    >
                      <Money value={payment.amount} size="sm" />
                    </Line>
                  ))}
                </div>
              )}
            </Section>

            <Section title={t('debtHistory')} icon={<CalendarClock />}>
              {!details ? (
                <Skeleton className="h-16 w-full rounded-2xl" />
              ) : details.payments.length === 0 ? (
                <p className="rounded-2xl border border-border-base bg-bg/70 px-4 py-3 text-sm text-text-muted">
                  {t('noRepayments')}
                </p>
              ) : (
                <ul className="divide-y divide-border-base rounded-2xl border border-border-base">
                  {details.payments.map((payment) => (
                    <li
                      key={payment.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-text">
                          <PaymentLabel
                            payment={{ method: payment.method, channelName: payment.channelName }}
                          />
                        </p>
                        <p className="truncate text-xs text-text-muted nums">
                          {dateTime(payment.createdAt)} · {payment.cashierName}
                        </p>
                      </div>
                      <Money value={payment.amount} tone="success" className="font-semibold" />
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
        )}
      </Dialog>

      {canRepay && <RepayDialog debt={debt} open={repayOpen} onOpenChange={setRepayOpen} />}
    </>
  );
}
