import type { ReactNode } from 'react';
import { formatMoney, type SaleDto, type SettingsDto } from '@chrono/shared';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { formatLocalDate } from '@/shared/lib/local-date';
import { PRINT_FONT_FAMILY, PRINT_FONT_LINKS, printWhenFontsReady } from '@/shared/lib/print';
import { PaymentLabel } from '@/features/payment/PaymentLabel';

/**
 * Чек для покупателя.
 *
 * Свёрстан под ширину 58 мм — стандарт чековых принтеров. Печатается
 * средствами браузера: у него уже есть шрифты с кириллицей и таджикскими
 * буквами, тогда как PDF пришлось бы собирать со встроенным шрифтом и всё
 * равно рисковать квадратиками вместо «ғ» и «ҳ».
 *
 * Та же вёрстка показывается на экране телефона — покупателю достаточно
 * посмотреть, а кассиру не нужно ничего печатать.
 */
export function ReceiptView({
  sale,
  settings,
  className,
}: {
  sale: SaleDto;
  settings: SettingsDto | undefined;
  className?: string;
}) {
  const { t } = useTranslation();

  const date = new Date(sale.createdAt).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div
      id="receipt-printable"
      className={className}
      style={{
        width: '58mm',
        maxWidth: '100%',
        margin: '0 auto',
        padding: '4mm 3mm',
        background: '#fff',
        color: '#000',
        fontFamily: PRINT_FONT_FAMILY,
        fontSize: '11px',
        lineHeight: 1.35,
      }}
    >
      {/* Удалённый чек — с отметкой сверху, и на экране, и на бумаге: его
          не спутать с действующим. */}
      {sale.canceledAt && (
        <div
          data-testid="receipt-canceled"
          style={{
            border: '2px solid #000',
            padding: '1.5mm 2mm',
            marginBottom: '3mm',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: '14px', fontWeight: 800, letterSpacing: '0.04em' }}>
            {t('receiptCanceledStamp')}
          </div>
          <div style={{ fontVariantNumeric: 'lining-nums proportional-nums' }}>
            {new Date(sale.canceledAt).toLocaleString('ru-RU', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
            {sale.canceledByName && ` · ${t('receiptCanceledBy')}: ${sale.canceledByName}`}
          </div>
        </div>
      )}

      <div style={{ textAlign: 'center', marginBottom: '3mm' }}>
        {/* Название — крупно, как на вывеске. Разрядка лёгкая: при широкой
            «24» читалось как «2 4». */}
        <div
          style={{
            fontSize: '20px',
            fontWeight: 700,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
          }}
        >
          {settings?.storeName ?? 'jewelry.tj'}
        </div>
        {settings?.storeAddress && <div>{settings.storeAddress}</div>}
        {settings?.storePhone && <div>{settings.storePhone}</div>}
      </div>

      <div style={{ borderTop: '1px dashed #000', paddingTop: '2mm', marginBottom: '2mm' }}>
        {/* Нулевой номер означает, что чек ещё не записан на сервере: там
            стоит прочерк, иначе ноль можно принять за настоящий номер. */}
        <Row label={`${t('receiptNumber')} ${sale.number > 0 ? sale.number : '—'}`} value={date} />
        <Row label={t('cashier')} value={sale.cashierName} />
        {/* Заказ с сайта — чтобы по бумажному чеку найти заказ. */}
        {sale.orderNumber != null && (
          <Row label={t('siteBadge')} value={`${t('orderNumber')} ${sale.orderNumber}`} />
        )}
      </div>

      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <tbody>
          {sale.items.map((item) => (
            <tr key={item.id}>
              <td colSpan={2} style={{ paddingTop: '1.5mm' }}>
                <div style={{ fontWeight: 600 }}>{pickName(item)}</div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontVariantNumeric: 'lining-nums proportional-nums',
                  }}
                >
                  <span>
                    {formatMoney(item.unitPrice)} × {item.quantity}
                    {item.discount > 0 && ` − ${formatMoney(item.discount)}`}
                  </span>
                  <span style={{ fontWeight: 700 }}>{formatMoney(item.total)}</span>
                </div>
                {item.returnedQuantity > 0 && (
                  <div>
                    {t('returnGoods')}: {item.returnedQuantity} {t('pieces')}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div style={{ borderTop: '1px dashed #000', marginTop: '2mm', paddingTop: '2mm' }}>
        {sale.discount > 0 && (
          <>
            <Row label={t('subtotal')} value={formatMoney(sale.subtotal)} />
            <Row label={t('discount')} value={`− ${formatMoney(sale.discount)}`} />
          </>
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '16px',
            fontWeight: 800,
            margin: '1.5mm 0',
            fontVariantNumeric: 'lining-nums proportional-nums',
          }}
        >
          <span style={{ textTransform: 'uppercase' }}>{t('total')}</span>
          <span>{formatMoney(sale.total)}</span>
        </div>

        {sale.payments.map((payment) => (
          <Row
            key={`${payment.method}:${payment.channelId ?? ''}`}
            label={<PaymentLabel payment={payment} logoClassName="size-4" />}
            value={formatMoney(payment.amount)}
          />
        ))}

        {sale.cashReceived !== null && (
          <>
            <Row label={t('received')} value={formatMoney(sale.cashReceived)} />
            <Row label={t('change')} value={formatMoney(sale.changeGiven ?? 0)} bold />
          </>
        )}
      </div>

      {/* Долг: на кого записан и до какого числа — чек остаётся у клиента
          напоминанием, а у кассы остаётся копия. */}
      {sale.debt && (
        <div style={{ borderTop: '1px dashed #000', marginTop: '2mm', paddingTop: '2mm' }}>
          <Row label={t('receiptDebt')} value={sale.debt.customerName} bold />
          <Row label={t('customerPhone')} value={sale.debt.customerPhone} />
          {sale.debt.dueDate && (
            <Row label={t('debtDueDate')} value={formatLocalDate(sale.debt.dueDate)} />
          )}
        </div>
      )}

      {sale.returnedTotal > 0 && (
        <div style={{ borderTop: '1px dashed #000', marginTop: '2mm', paddingTop: '2mm' }}>
          <Row label={t('returnsTotal')} value={`− ${formatMoney(sale.returnedTotal)}`} bold />
        </div>
      )}

      <div
        style={{
          borderTop: '1px dashed #000',
          marginTop: '2mm',
          paddingTop: '2mm',
          textAlign: 'center',
        }}
      >
        {settings?.receiptFooter && <div>{settings.receiptFooter}</div>}
      </div>
    </div>
  );
}

function Row({ label, value, bold }: { label: ReactNode; value: string; bold?: boolean }) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: '2mm',
        fontWeight: bold ? 700 : 400,
        fontVariantNumeric: 'lining-nums proportional-nums',
      }}
    >
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

/**
 * Печатает чек, не уводя кассира со страницы.
 *
 * Содержимое копируется в отдельное окно: печать самой страницы утащила бы
 * на бумагу интерфейс кассы, а скрывать его правилами CSS пришлось бы во
 * всех местах, откуда чек можно напечатать.
 */
export function printReceipt(): void {
  const source = document.getElementById('receipt-printable');
  if (!source) return;

  // В окно печати стили приложения не попадают, поэтому всё, что на бумаге
  // не нужно (логотипы банков), вырезается из копии заранее.
  const copy = source.cloneNode(true) as HTMLElement;
  for (const element of copy.querySelectorAll('.no-print')) element.remove();

  const printWindow = window.open('', '_blank', 'width=420,height=640');
  if (!printWindow) return;

  printWindow.document.write(`<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <title>Чек</title>
    ${PRINT_FONT_LINKS}
    <style>
      @page { size: 58mm auto; margin: 0; }
      body { margin: 0; font-family: ${PRINT_FONT_FAMILY}; }
    </style>
  </head>
  <body>${copy.outerHTML}</body>
</html>`);

  printWindow.document.close();
  printWindow.focus();

  printWhenFontsReady(printWindow);
}
