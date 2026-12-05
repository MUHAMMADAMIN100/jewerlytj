import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, ClipboardList, ShoppingCart, X } from 'lucide-react';
import {
  formatMoney,
  normalizeScannedBarcode,
  type CreateSaleInput,
  type ProductDto,
  type SaleDto,
} from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useMediaQuery } from '@/shared/lib/use-media-query';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { Avatar, Button, Card, EmptyState, toast } from '@/shared/ui';
import { useAuthStore, useIsOwner } from '@/entities/auth/model';
import { findProductByBarcode } from '@/entities/product/api';
import { useCreateSale } from '@/entities/sale/api';
import { useCurrentShift } from '@/entities/shift/api';
import { CartPanel } from '@/features/cart/CartPanel';
import { ProductPicker } from '@/features/cart/ProductPicker';
import { useProductEditor } from '@/pages/products/use-product-editor';
import { takeCartSnapshot, useCartStore, useCartTotals } from '@/features/cart/model';
import { PaymentDialog, type PaymentResult } from '@/features/payment/PaymentDialog';
import { RecognizeButton } from '@/features/recognition/RecognizeButton';
import { CameraScanner, preloadScanner, type ScanOutcome } from '@/features/scanner/CameraScanner';
import { primeScanSound } from '@/features/scanner/scan-sound';
import { useHardwareScanner } from '@/features/scanner/use-hardware-scanner';
import { SaleResultDialog, type PendingSale } from './SaleResultDialog';
import { ScannedProductDialog } from './ScannedProductDialog';

/**
 * Курсор стоит в поле ввода внутри открытого окна: штрихкод, который туда
 * напечатал сканер (например, в форме товара), — для этого поля, а не для
 * кассы.
 */
function typingInDialog(): boolean {
  const active = document.activeElement;
  return (
    active instanceof HTMLElement &&
    active.matches('input, textarea, [contenteditable="true"]') &&
    active.closest('[role="dialog"]') !== null
  );
}

/**
 * Вход в «Смену» с кассы телефона: закрыть смену, выйти, сменить тему и язык.
 *
 * Стоит в строке поиска, а не рядом со «Сканировать»: в том ряду на телефоне
 * шириной 360–375 px с ним не помещается подпись кнопки. На компьютере смена —
 * под именем внизу боковой панели, поэтому кружок только на узком экране.
 */
function ShiftAvatarLink({ name }: { name: string }) {
  const { t } = useTranslation();

  return (
    <Link
      to="/shift"
      aria-label={`${t('navShift')}: ${name}`}
      className={cn(
        'shrink-0 rounded-full transition-transform duration-150 active:scale-[0.97] lg:hidden',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
      )}
    >
      <Avatar name={name} className="size-12 rounded-full text-lg" />
    </Link>
  );
}

export default function PosPage() {
  const { t } = useTranslation();
  const user = useAuthStore((state) => state.user);

  const { data: shift, isLoading: shiftLoading } = useCurrentShift();
  const items = useCartStore((state) => state.items);
  const addToCart = useCartStore((state) => state.add);
  const clearCart = useCartStore((state) => state.clear);
  const restoreCart = useCartStore((state) => state.restore);
  const totals = useCartTotals();

  const isOwner = useIsOwner();
  // Владелец правит и удаляет товары прямо с кассы, той же формой, что в «Товарах».
  const editor = useProductEditor();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<'catalog' | 'cart'>('catalog');
  const [pendingSale, setPendingSale] = useState<PendingSale | null>(null);
  /** Найденный сканером товар — окно с ценой и кнопкой «В корзину». */
  const [scanned, setScanned] = useState<ProductDto | null>(null);
  /** Найден камерой: окно с товаром откроется, когда закроется камера. */
  const foundByCamera = useRef<ProductDto | null>(null);
  /** Уведомление «Добавлено» о прошлом товаре. */
  const addedNotice = useRef<string | null>(null);
  // Корзина на экране рядом с каталогом — на компьютере (lg), на телефоне —
  // только на своей вкладке.
  const wide = useMediaQuery('(min-width: 1024px)');

  const createSale = useCreateSale();

  /**
   * Показывает найденный товар. «Добавлено» о прошлом товаре убирается: на
   * телефоне оно висело поверх нового окна и закрывало его цену.
   */
  const showScanned = useCallback((product: ProductDto) => {
    if (addedNotice.current) toast.dismiss(addedNotice.current);
    addedNotice.current = null;
    setScanned(product);
  }, []);

  /**
   * Обработка отсканированного кода.
   *
   * Один путь и для камеры, и для проводного сканера: различий в поведении
   * быть не должно, кассир использует то, что под рукой. Найденный товар в
   * корзину сам не попадает — открывается окно с ценой, и кассир решает,
   * класть ли его. Отличается только то, где показать ошибку: камера
   * показывает её у себя в окне и сама пищит, для проводного сканера она
   * всплывает уведомлением.
   */
  const handleBarcode = useCallback(
    async (raw: string, source: 'camera' | 'hardware'): Promise<ScanOutcome> => {
      const barcode = normalizeScannedBarcode(raw);
      if (!barcode) return { ok: false, message: t('notFoundByBarcode') };

      let outcome: ScanOutcome;
      try {
        const product = await findProductByBarcode(barcode);

        if (product.archived) {
          outcome = { ok: false, message: `${pickName(product)} — ${t('archived')}` };
        } else {
          if (source === 'camera') {
            // Камера ещё показывает зелёную галочку; товар — когда она закроется.
            foundByCamera.current = product;
          } else {
            navigator.vibrate?.(30);
            // Окно уже открыто — в нём просто появляется новый товар.
            showScanned(product);
          }
          return { ok: true };
        }
      } catch (error) {
        outcome = { ok: false, message: `${describeError(error)}: ${barcode}` };
      }

      if (source === 'hardware') toast.error(outcome.message);
      return outcome;
    },
    [showScanned, t],
  );

  // Аппаратный сканер слушается всегда, пока открыта касса: отдельно включать
  // его не нужно, и это главный способ ввода на компьютере.
  useHardwareScanner(
    (barcode) => {
      if (!typingInDialog()) void handleBarcode(barcode, 'hardware');
    },
    { enabled: !paymentOpen && !scannerOpen },
  );

  /**
   * Закрывает камеру. Если она успела найти товар (галочка уже видна, а
   * кассир нажал «Закрыть»), окно с товаром всё равно открывается.
   */
  function closeCamera() {
    setScannerOpen(false);
    const product = foundByCamera.current;
    foundByCamera.current = null;
    if (product) showScanned(product);
  }

  function addScanned(product: ProductDto) {
    addToCart(product);
    setScanned(null);
    // Корзины не видно — на телефоне она на другой вкладке: уведомление
    // говорит, что именно в неё попало.
    if (!wide && mobileTab !== 'cart') {
      addedNotice.current = toast.success(
        `${t('scanAdded')}: ${pickName(product)} · ${formatMoney(product.price)}`,
      );
    }
  }

  // Распознаватель камеры грузится заранее, пока кассир осматривается: по
  // нажатию «Сканировать» ждать остаётся только саму камеру.
  useEffect(() => {
    const timer = window.setTimeout(preloadScanner, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  function openScanner() {
    // Звук разрешается прямо в нажатии: иначе Safari не пискнет при скане.
    primeScanSound();
    foundByCamera.current = null;
    setScannerOpen(true);
  }

  function handlePick(product: ProductDto) {
    addToCart(product);
  }

  /**
   * Проведение продажи.
   *
   * Чек показывается сразу, ещё до ответа сервера, а корзина очищается: с
   * точки зрения кассира продажа уже завершена, и он поворачивается к
   * следующему покупателю. Если сервер ответит отказом, на чеке появится
   * предупреждение с кнопкой повтора — идентификатор чека уже сгенерирован,
   * поэтому повтор не создаст дубль.
   */
  function handlePayment(result: PaymentResult) {
    if (!shift || items.length === 0) return;

    const saleId = crypto.randomUUID();

    const input: CreateSaleInput = {
      id: saleId,
      items: items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discount: item.discount,
      })),
      orderDiscount: totals.orderDiscount,
      payments: result.payments.map((payment) => ({
        method: payment.method,
        amount: payment.amount,
        ...(payment.channelId ? { channelId: payment.channelId } : {}),
      })),
      ...(result.cashReceived !== undefined ? { cashReceived: result.cashReceived } : {}),
      ...(result.customer ? { customer: result.customer } : {}),
      ...(result.sms ? { sms: result.sms } : {}),
    };

    const cashPaid = result.payments.find((payment) => payment.method === 'CASH')?.amount ?? 0;

    // Черновик чека для мгновенного показа. Номер подставится, когда придёт
    // ответ сервера, — до тех пор на его месте стоит прочерк.
    const optimistic: SaleDto = {
      id: saleId,
      number: 0,
      shiftId: shift.id,
      cashierId: user?.id ?? '',
      cashierName: user?.fullName ?? '',
      items: items.map((item, index) => {
        const line = totals.lines[index];
        return {
          id: `${saleId}-${index}`,
          productId: item.productId,
          nameRu: item.nameRu,
          nameTj: item.nameTj,
          barcode: item.barcode,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          discount: line?.totalDiscount ?? item.discount,
          total: line?.netTotal ?? item.unitPrice * item.quantity - item.discount,
          returnedQuantity: 0,
        };
      }),
      payments: result.payments,
      subtotal: totals.subtotal,
      discount: totals.discountTotal,
      total: totals.total,
      cashReceived: result.cashReceived ?? null,
      changeGiven: result.cashReceived !== undefined ? result.cashReceived - cashPaid : null,
      returnedTotal: 0,
      canceledAt: null,
      canceledByName: null,
      cancelBlock: null,
      orderId: null,
      orderNumber: null,
      coverPhotoId: null,
      // Смс уйдёт после записи чека на сервере; до тех пор — «отправляется».
      sms: result.sms ? { phone: result.sms.phone, status: 'QUEUED', error: null } : null,
      // Идентификатор долга придёт с сервера; до тех пор в чеке уже видно,
      // на кого записан долг.
      debt: result.customer
        ? {
            id: '',
            customerName: result.customer.name,
            customerPhone: result.customer.phone,
            dueDate: result.customer.dueDate ?? null,
          }
        : null,
      createdAt: new Date().toISOString(),
    };

    const cart = takeCartSnapshot();
    setPendingSale({ sale: optimistic, input, cart, status: 'saving' });
    setPaymentOpen(false);
    clearCart();

    sendSale({ sale: optimistic, input, cart, status: 'saving' });
  }

  function sendSale(pending: PendingSale) {
    createSale.mutate(pending.input, {
      onSuccess: (saved) => {
        setPendingSale({ ...pending, sale: saved, status: 'saved' });
      },
      onError: (error) => {
        setPendingSale({ ...pending, status: 'failed', error: describeError(error) });
      },
    });
  }

  if (shiftLoading) {
    return <div className="p-4" aria-busy="true" />;
  }

  if (!shift) {
    return (
      <div className="flex min-h-[70dvh] items-center justify-center p-5">
        <Card className="w-full max-w-md">
          <EmptyState
            icon={<ClipboardList />}
            title={t('shiftNotOpen')}
            hint={t('shiftOpenHint')}
            action={
              <Button asChild variant="primary" size="lg">
                <Link to="/shift">{t('shiftOpen')}</Link>
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  return (
    /**
     * Касса занимает экран между строкой телефона с часами и нижней
     * навигацией (4rem и выступ экрана): оболочка уже отступила сверху на
     * высоту часов, поэтому она вычитается и здесь — иначе экран стал бы
     * выше видимой части и прокручивался.
     *
     * Переключатель «Товары / Корзина» стоит в общем потоке последним
     * элементом, а не висит поверх страницы: раньше его высота вычиталась
     * магическим числом, и любая правка отступов ломала расчёт.
     */
    <div
      className={cn(
        'flex flex-col lg:flex-row',
        'h-[calc(100dvh-4rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))]',
        'lg:h-[calc(100dvh-env(safe-area-inset-top,0px))]',
      )}
    >
      {/* Каталог. На телефоне — вкладка, на компьютере — левая колонка. */}
      <section
        className={cn(
          'flex min-h-0 min-w-0 flex-1 flex-col',
          mobileTab === 'cart' && 'hidden lg:flex',
        )}
      >
        <div className="flex items-center gap-3 border-b border-border-base bg-surface/80 px-4 py-3 lg:hidden">
          <Button variant="gold" size="md" className="flex-1" onClick={openScanner}>
            <Camera />
            {t('scan')}
          </Button>
          <RecognizeButton onPick={handlePick} className="flex-1" />
        </div>

        <ProductPicker
          onPick={handlePick}
          actions={isOwner ? editor : undefined}
          searchAddon={<ShiftAvatarLink name={user?.fullName ?? '?'} />}
          className="flex-1"
        />
        {isOwner && editor.dialogs}
      </section>

      {/* Корзина. */}
      <section
        className={cn(
          // flex-1 на телефоне прижимает кнопку оплаты к нижнему краю: без
          // него секция сжимается по содержимому и под кнопкой остаётся
          // пустая полоса.
          'flex min-h-0 w-full min-w-0 flex-1 flex-col lg:w-[26rem] lg:flex-none xl:w-[30rem]',
          // На компьютере корзина — белая колонка с кромкой шампанского
          // слева: плоская, чтобы карточки товаров и итог не лежали
          // карточкой в карточке.
          'lg:border-l lg:border-border-base lg:bg-surface',
          mobileTab === 'catalog' && 'hidden lg:flex',
        )}
      >
        {/* Штрихкод — главное: сканер золотой; «По фото» — запасной путь
            для товара без этикетки. */}
        <div className="hidden grid-cols-2 gap-3 border-b border-border-base bg-surface px-4 py-4 lg:grid lg:pt-6">
          <Button variant="gold" size="md" block onClick={openScanner}>
            <Camera />
            {t('scan')}
          </Button>
          <RecognizeButton onPick={handlePick} block />
        </div>

        <CartPanel onPay={() => setPaymentOpen(true)} className="flex-1" />
      </section>

      {/* Переключатель «каталог / корзина» на телефоне. */}
      <div
        className={cn(
          'flex shrink-0 gap-3 border-t border-border-base bg-surface/90 px-4 py-3',
          'lg:hidden no-print',
        )}
      >
        <Button
          variant={mobileTab === 'catalog' ? 'gold' : 'secondary'}
          size="md"
          className="flex-1"
          onClick={() => setMobileTab('catalog')}
        >
          {t('products')}
        </Button>

        <Button
          variant={mobileTab === 'cart' ? 'gold' : 'secondary'}
          size="md"
          className="flex-1"
          onClick={() => setMobileTab('cart')}
        >
          <ShoppingCart />
          {t('cart')}
          {items.length > 0 && (
            <span
              // Ключ меняется с каждым добавленным товаром, и значок
              // подпрыгивает — корзина на телефоне скрыта, а видеть, что
              // скан попал в неё, нужно.
              key={items.reduce((sum, item) => sum + item.quantity, 0)}
              className="ml-1 rounded-full bg-ink px-1.5 text-xs font-bold text-on-ink animate-pop"
            >
              {items.length}
            </span>
          )}
        </Button>
      </div>

      {/* Сканер камерой. Отдельным окном, чтобы видео не работало фоном и не
          съедало батарею, пока кассир ищет товар руками. */}
      {scannerOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black p-4 pt-safe">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">{t('scan')}</h2>
            <button
              type="button"
              onClick={closeCamera}
              aria-label={t('close')}
              className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white"
            >
              <X className="size-6" />
            </button>
          </div>

          <CameraScanner
            className="flex-1"
            onDetected={(barcode) => handleBarcode(barcode, 'camera')}
            onDone={closeCamera}
          />

          <Button
            variant="secondary"
            size="lg"
            block
            className="mt-3 mb-safe"
            onClick={closeCamera}
          >
            {t('close')}
          </Button>
        </div>
      )}

      <ScannedProductDialog
        product={scanned}
        onAdd={addScanned}
        onClose={() => setScanned(null)}
      />

      <PaymentDialog
        open={paymentOpen}
        onOpenChange={setPaymentOpen}
        total={totals.total}
        onConfirm={handlePayment}
      />

      <SaleResultDialog
        pending={pendingSale}
        onClose={() => setPendingSale(null)}
        onRetry={() => {
          if (!pendingSale) return;
          const retry: PendingSale = { ...pendingSale, status: 'saving' };
          setPendingSale(retry);
          sendSale(retry);
        }}
        onRestoreCart={() => {
          if (!pendingSale) return;
          // Кассир решил не ждать связь: корзина возвращается как была, со
          // всеми скидками, и продажу можно провести заново.
          restoreCart(pendingSale.cart);
          setPendingSale(null);
          setMobileTab('cart');
        }}
      />
    </div>
  );
}
