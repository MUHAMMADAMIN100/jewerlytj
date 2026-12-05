import { useEffect, useState } from 'react';
import { HandCoins, Printer, Receipt, RotateCcw, Trash2 } from 'lucide-react';
import type { SaleCancelBlock, SaleDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useTranslation, type TranslationKey } from '@/shared/lib/i18n';
import { PAGE_SIZE, usePageNumber } from '@/shared/lib/use-page';
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Money,
  Pagination,
  SearchField,
  Skeleton,
  toast,
} from '@/shared/ui';
import { useIsOwner } from '@/entities/auth/model';
import {
  useCancelSale,
  useSalesPage,
  useSalesSummary,
  type SalesFilters as SalesQuery,
} from '@/entities/sale/api';
import { useSettings } from '@/entities/settings/api';
import { printReceipt, ReceiptView } from '@/features/receipt/ReceiptView';
import { ReceiptThumb } from '@/features/receipt/ReceiptThumb';
import { SmsStatusLine } from '@/features/receipt/SmsStatusLine';
import { DebtDetailsDialog } from '@/pages/debts/DebtDetailsDialog';
import { ConfirmCancelSaleDialog } from './ConfirmCancelSaleDialog';
import { ReturnDialog } from './ReturnDialog';
import {
  SalesFilters,
  defaultSalesFilters,
  periodRange,
  type SalesFilterState,
} from './SalesFilters';

/** Почему чек нельзя удалить — объяснение по нажатию на неактивную кнопку. */
const CANCEL_BLOCK: Record<SaleCancelBlock, TranslationKey> = {
  RETURNED: 'cancelBlockReturned',
  DEBT_REPAID: 'cancelBlockDebtRepaid',
};

export default function SalesPage() {
  const { t } = useTranslation();
  const isOwner = useIsOwner();

  const [rawSearch, setRawSearch] = useState('');
  const [search, setSearch] = useState('');
  const [openSale, setOpenSale] = useState<SaleDto | null>(null);
  const [returnSale, setReturnSale] = useState<SaleDto | null>(null);
  const [debtId, setDebtId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<SaleDto | null>(null);
  const [filters, setFilters] = useState<SalesFilterState>(defaultSalesFilters);
  const cancelSale = useCancelSale();

  useEffect(() => {
    const timer = setTimeout(() => setSearch(rawSearch), 200);
    return () => clearTimeout(timer);
  }, [rawSearch]);

  // Номер чека, период и способ оплаты работают вместе.
  const query: SalesQuery = {
    search,
    ...periodRange(filters),
    ...(filters.method ? { method: filters.method } : {}),
    ...(filters.channelId ? { channelId: filters.channelId } : {}),
  };
  // Страницы по 10: новый поиск или фильтр открывает первую.
  const [page, setPage] = usePageNumber(JSON.stringify(query));
  const { data: salesPage, isLoading, isPlaceholderData } = useSalesPage(query, page);
  const sales = salesPage?.items;
  const { data: summary } = useSalesSummary(query);
  const stale = rawSearch !== search || isPlaceholderData;
  const { data: settings } = useSettings();

  // Открытый чек берётся из свежего списка: после возврата он должен сразу
  // показывать новые остатки по позициям.
  const currentSale = openSale
    ? (sales?.find((sale) => sale.id === openSale.id) ?? openSale)
    : null;

  /**
   * «Удалить» у чека. По чеку с возвратом или с погашением долга кнопка
   * выглядит неактивной, но нажатие объясняет почему — иначе владелец не
   * понял бы, отчего она не работает.
   */
  function requestCancel(sale: SaleDto) {
    if (sale.cancelBlock) {
      toast.error(t(CANCEL_BLOCK[sale.cancelBlock]));
      return;
    }
    setCancelTarget(sale);
  }

  async function confirmCancel() {
    if (!cancelTarget) return;
    try {
      const canceled = await cancelSale.mutateAsync(cancelTarget.id);
      toast.success(`${t('receiptNumber')} ${canceled.number} — ${t('receiptDeletedToast')}`);
      // Открытый чек сразу показывает отметку «удалён».
      if (openSale?.id === canceled.id) setOpenSale(canceled);
      setCancelTarget(null);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-inset z-10 bg-surface border-b border-border-base px-4 pt-4 pb-3 lg:px-6 lg:pt-6">
        <h1 className="mb-3 title-display text-[2rem] text-text lg:text-[2.5rem]">
          {t('salesHistory')}
        </h1>

        <SearchField
          value={rawSearch}
          onValueChange={setRawSearch}
          placeholder={t('searchByNumber')}
          aria-label={t('searchByNumber')}
          inputMode="numeric"
        />
      </header>

      <div className="flex flex-1 flex-col gap-4 p-4 pb-24 lg:p-6">
        <SalesFilters value={filters} onChange={setFilters} summary={summary} />

        {isLoading ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="h-20 w-full" />
            ))}
          </div>
        ) : !sales || sales.length === 0 ? (
          <EmptyState icon={<Receipt />} title={t('nothingFound')} />
        ) : (
          // Пока грузится новый отбор, на экране прошлый список — приглушённый
          // и не нажимается, чтобы не открыть чек, которого в отборе нет.
          <ul
            aria-busy={stale}
            className={cn(
              'stagger flex flex-col gap-3 transition-opacity duration-150',
              stale && 'pointer-events-none opacity-40',
            )}
          >
            {sales.map((sale) => {
              const canceled = Boolean(sale.canceledAt);
              return (
                <li key={sale.id} data-testid="sale-row" data-canceled={canceled || undefined}>
                  {/* Нажатие в любом месте карточки открывает чек; «Удалить» —
                      отдельная кнопка рядом с суммой. */}
                  <Card
                    onClick={() => setOpenSale(sale)}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 px-4 py-3 transition-all',
                      'hover:border-brand-2/45 hover:shadow-raised',
                    )}
                  >
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setOpenSale(sale);
                      }}
                      className={cn(
                        'flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left',
                        canceled && 'opacity-60',
                      )}
                    >
                      {/* Фото самого дорогого товара чека: покупку узнают с
                          одного взгляда. Без фото — значок чека. */}
                      <ReceiptThumb
                        photoId={sale.coverPhotoId}
                        extra={sale.items.length - 1}
                        muted={canceled}
                        iconClassName={
                          canceled
                            ? 'bg-bg-subtle text-text-faint'
                            : sale.returnedTotal > 0
                              ? 'bg-danger-soft text-danger'
                              : 'bg-brand-soft text-brand-text'
                        }
                      />

                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-bold text-text">
                          {t('receiptNumber')} {sale.number}
                          {canceled && <Badge tone="neutral">{t('receiptCanceled')}</Badge>}
                          {sale.orderNumber !== null && (
                            <Badge tone="brand">{t('siteBadge')}</Badge>
                          )}
                          {!canceled && sale.returnedTotal > 0 && (
                            <Badge tone="danger">{t('returnGoods')}</Badge>
                          )}
                          {sale.debt && <Badge tone="warning">{t('toDebt')}</Badge>}
                        </span>
                        <span className="block truncate text-xs text-text-faint">
                          {new Date(sale.createdAt).toLocaleString('ru-RU', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                          {' · '}
                          {sale.cashierName}
                          {sale.debt && ` · ${sale.debt.customerName}`}
                          {' · '}
                          {sale.items.reduce((sum, item) => sum + item.quantity, 0)} {t('pieces')}
                          {canceled &&
                            sale.canceledByName &&
                            ` · ${t('receiptCanceledBy')}: ${sale.canceledByName}`}
                        </span>
                      </span>
                    </button>

                    {isOwner && !canceled && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`${t('deleteReceipt')} № ${sale.number}`}
                        title={
                          sale.cancelBlock ? t(CANCEL_BLOCK[sale.cancelBlock]) : t('deleteReceipt')
                        }
                        aria-disabled={sale.cancelBlock ? true : undefined}
                        data-testid="sale-row-delete"
                        onClick={(event) => {
                          event.stopPropagation();
                          requestCancel(sale);
                        }}
                        className={cn(
                          'shrink-0 text-danger hover:bg-danger-soft hover:text-danger',
                          sale.cancelBlock && 'opacity-40',
                        )}
                      >
                        <Trash2 />
                      </Button>
                    )}

                    {/* У владельца колонка суммы одной ширины: иначе корзины
                        в соседних строках стоят вразнобой. */}
                    <div
                      className={cn(
                        'shrink-0 text-right',
                        isOwner && 'min-w-26 sm:min-w-32',
                        canceled && 'opacity-60',
                      )}
                    >
                      <Money
                        value={sale.total}
                        size="lg"
                        className={cn(canceled && 'line-through')}
                      />
                      {isOwner && sale.profit !== undefined && !canceled && (
                        <p className="text-xs text-text-faint">
                          {t('profit')}: <Money value={sale.profit} size="sm" tone="success" />
                        </p>
                      )}
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}

        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={salesPage?.total ?? 0}
          onPageChange={setPage}
        />
      </div>

      {/* Просмотр чека с возможностью печати, возврата и удаления. */}
      <Dialog
        open={currentSale !== null}
        onOpenChange={(open) => !open && setOpenSale(null)}
        title={`${t('receiptNumber')} ${currentSale?.number ?? ''}`}
        size="sm"
        footer={
          <div className="flex flex-col gap-3">
            {currentSale?.debt && !currentSale.canceledAt && (
              <Button
                variant="gold"
                size="lg"
                block
                onClick={() => setDebtId(currentSale.debt?.id ?? null)}
              >
                <HandCoins />
                {t('openDebt')}
              </Button>
            )}
            <div className="flex gap-3">
              <Button variant="secondary" size="lg" block onClick={() => printReceipt()}>
                <Printer />
                {t('print')}
              </Button>

              {currentSale &&
                !currentSale.canceledAt &&
                currentSale.items.some((item) => item.quantity - item.returnedQuantity > 0) && (
                  <Button
                    variant="dangerSoft"
                    size="lg"
                    block
                    onClick={() => setReturnSale(currentSale)}
                  >
                    <RotateCcw />
                    {t('returnGoods')}
                  </Button>
                )}
            </div>
            {isOwner && currentSale && !currentSale.canceledAt && (
              <Button
                variant="ghost"
                size="lg"
                block
                aria-disabled={currentSale.cancelBlock ? true : undefined}
                data-testid="receipt-delete"
                onClick={() => requestCancel(currentSale)}
                className={cn(
                  'text-danger hover:bg-danger-soft hover:text-danger',
                  currentSale.cancelBlock && 'opacity-50',
                )}
              >
                <Trash2 />
                {t('deleteReceipt')}
              </Button>
            )}
          </div>
        }
      >
        {currentSale && (
          <div className="flex flex-col gap-3">
            <div className="overflow-hidden rounded-2xl border border-border-base shadow-card">
              <ReceiptView sale={currentSale} settings={settings} />
            </div>
            {currentSale.sms && <SmsStatusLine sms={currentSale.sms} />}
          </div>
        )}
      </Dialog>

      <DebtDetailsDialog
        debtId={debtId}
        open={debtId !== null}
        onOpenChange={(open) => !open && setDebtId(null)}
      />

      <ConfirmCancelSaleDialog
        sale={cancelTarget}
        busy={cancelSale.isPending}
        onOpenChange={(open) => !open && setCancelTarget(null)}
        onConfirm={() => void confirmCancel()}
      />

      <ReturnDialog
        sale={returnSale}
        open={returnSale !== null}
        // Чек остаётся открытым: после возврата он сразу показывает, сколько
        // по каждой позиции уже вернули.
        onOpenChange={(open) => {
          if (!open) setReturnSale(null);
        }}
      />
    </div>
  );
}
