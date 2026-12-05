import { useEffect, useRef, useState } from 'react';
import { formatMoney, parseMoney, type ProductDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { useTranslation } from '@/shared/lib/i18n';
import { Button, Dialog, Input, toast } from '@/shared/ui';
import { Archive, ArchiveRestore, RefreshCw } from 'lucide-react';
import { useAddProductPhoto, useCreateProduct, useUpdateProduct } from '@/entities/product/api';
import { PendingPhotos, ProductPhotos } from '@/features/product-photos/ProductPhotos';
import { toUpload, type PreparedPhoto } from '@/features/product-photos/prepare';
import { useSettings } from '@/entities/settings/api';
import { BarcodeField } from './BarcodeField';
import { CategoryField } from './CategoryField';

interface FormState {
  name: string;
  barcode: string;
  categoryId: string;
  price: string;
  averageCost: string;
  stock: string;
  minStock: string;
}

const EMPTY: FormState = {
  name: '',
  barcode: '',
  categoryId: '',
  price: '',
  averageCost: '',
  stock: '',
  minStock: '',
};

/**
 * Карточка товара.
 *
 * Пустое поле штрихкода означает «сгенерировать внутренний код» — так товар
 * без заводской маркировки заводится за один шаг, без отдельной кнопки.
 *
 * Остаток задаётся только при создании: у существующего товара он меняется
 * корректировкой склада, чтобы история движения не расходилась с правдой.
 * У нового товара в поле сразу 1 — обычно заводят то, что держат в руках.
 *
 * forPurchase — товар заводится из прихода (владельцем или кассиром):
 * остатка и закупочной цены в форме нет, их задаёт строка прихода. Иначе
 * товар пришёл бы дважды, а кассиру закупочная цена в форме и не положена.
 */
export function ProductFormDialog({
  product,
  open,
  onOpenChange,
  onOpenExisting,
  onArchive,
  onRestore,
  onRegenerate,
  forPurchase = false,
  onCreated,
}: {
  product: ProductDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Отсканированный код уже принадлежит товару — открыть его вместо нового. */
  onOpenExisting: (product: ProductDto) => void;
  onArchive?: (product: ProductDto) => void;
  /** Вернуть товар из архива: отправленный туда по ошибке снова продаётся. */
  onRestore?: (product: ProductDto) => void;
  onRegenerate?: (product: ProductDto) => void;
  forPurchase?: boolean;
  /** Новый товар сохранён — например, чтобы сразу добавить его в приход. */
  onCreated?: (product: ProductDto) => void;
}) {
  const { t } = useTranslation();
  const createProduct = useCreateProduct();
  const updateProduct = useUpdateProduct();
  const addPhoto = useAddProductPhoto();
  /** Фото нового товара ждут его сохранения — у товара ещё нет адреса. */
  const [pendingPhotos, setPendingPhotos] = useState<PreparedPhoto[]>([]);
  const [photosBusy, setPhotosBusy] = useState(false);
  const { data: settings } = useSettings();

  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});

  const isEdit = product !== null;
  const nameRef = useRef<HTMLInputElement>(null);
  const barcodeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setPendingPhotos([]);
    setPhotosBusy(false);

    if (product) {
      setForm({
        name: product.nameRu,
        barcode: product.barcode,
        categoryId: product.categoryId ?? '',
        price: formatMoney(product.price, { grouping: false }),
        averageCost:
          product.averageCost !== undefined
            ? formatMoney(product.averageCost, { grouping: false })
            : '',
        stock: String(product.stock),
        minStock: String(product.minStock),
      });
    } else {
      // Порог «заканчивается» из настроек магазина — минимальный остаток
      // нового товара по умолчанию. Ноль в поле означает «не следить».
      setForm({
        ...EMPTY,
        stock: forPurchase ? '' : '1',
        minStock: settings ? String(settings.lowStockThreshold) : '',
      });
    }
    // Настройки подставляются только при открытии: пришедшие позже по сокету
    // не должны затирать то, что владелец уже ввёл.
  }, [open, product]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }

  function validate(): boolean {
    const next: Partial<Record<keyof FormState, string>> = {};

    if (!form.name.trim()) next.name = t('nameRequired');

    const price = parseMoney(form.price);
    if (price === null || price <= 0) next.price = t('priceRequired');

    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit() {
    if (!validate()) return;

    const price = parseMoney(form.price) ?? 0;
    const averageCost = parseMoney(form.averageCost) ?? 0;

    try {
      if (isEdit && product) {
        await updateProduct.mutateAsync({
          id: product.id,
          input: {
            nameRu: form.name.trim(),
            categoryId: form.categoryId || null,
            price,
            averageCost,
            minStock: Number(form.minStock) || 0,
            ...(form.barcode.trim() !== product.barcode ? { barcode: form.barcode.trim() } : {}),
          },
        });
      } else {
        const created = await createProduct.mutateAsync({
          nameRu: form.name.trim(),
          // Пустое поле — сервер выдаст внутренний код сам.
          ...(form.barcode.trim() ? { barcode: form.barcode.trim() } : {}),
          categoryId: form.categoryId || null,
          price,
          // Из прихода товар заводится пустым: количество и цену даст приход.
          ...(forPurchase ? { stock: 0 } : { averageCost, stock: Number(form.stock) || 0 }),
          minStock: Number(form.minStock) || 0,
        });
        // Товар уже сохранён; фото, которое не ушло, можно добавить позже
        // в карточке — сохранение из-за него не отменяется.
        for (const photo of pendingPhotos) {
          await addPhoto
            .mutateAsync({ productId: created.id, ...toUpload(photo) })
            .catch((error) => toast.error(describeError(error)));
          URL.revokeObjectURL(photo.preview);
        }
        onCreated?.(created);
      }

      // Из прихода товар сразу встаёт строкой — это и есть ответ. «Сохранено»
      // на телефоне висело бы поверх строки, где как раз вводят цену.
      if (!forPurchase) toast.success(t('saved'));
      onOpenChange(false);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  const price = parseMoney(form.price) ?? 0;
  const cost = parseMoney(form.averageCost) ?? 0;
  const marginPercent = cost > 0 ? Math.round(((price - cost) / cost) * 100) : null;

  const minStockField = (
    <Input
      label={t('minStock')}
      type="number"
      inputMode="numeric"
      min={0}
      value={form.minStock}
      onChange={(event) => update('minStock', event.target.value)}
      placeholder="0"
      hint={t('lowStock')}
    />
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t('editProduct') : t('newProduct')}
      size="md"
      // Новый товар начинают со штрихкода, и курсор ставит само окно: поверх
      // другого окна (выбор позиции в приходе) автофокус поля перехватывался
      // нижним окном, и код со сканера уходил в никуда.
      initialFocus={isEdit ? undefined : barcodeRef}
      footer={
        <div className="flex flex-col gap-3">
          {isEdit && product && (
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button variant="outline" size="md" block onClick={() => onRegenerate?.(product)}>
                <RefreshCw />
                {t('regenerateBarcode')}
              </Button>
              {product.archived ? (
                <Button variant="gold" size="md" block onClick={() => onRestore?.(product)}>
                  <ArchiveRestore />
                  {t('restoreFromArchive')}
                </Button>
              ) : (
                <Button variant="dangerSoft" size="md" block onClick={() => onArchive?.(product)}>
                  <Archive />
                  {t('archive')}
                </Button>
              )}
            </div>
          )}
          <div className="flex gap-3">
            <Button variant="secondary" size="lg" block onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button
              variant="primary"
              size="lg"
              block
              // Пока снимок обрабатывается или фото отправляются, сохранение
              // ждёт: иначе товар ушёл бы без фото.
              loading={
                createProduct.isPending ||
                updateProduct.isPending ||
                addPhoto.isPending ||
                photosBusy
              }
              onClick={() => void handleSubmit()}
            >
              {t('save')}
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Штрихкод первым: товар обычно заводят, держа его в руках, и
            быстрее всего начать со сканирования. */}
        <BarcodeField
          ref={barcodeRef}
          value={form.barcode}
          onChange={(barcode) => update('barcode', barcode)}
          onComplete={() => nameRef.current?.focus()}
          onOpenExisting={onOpenExisting}
          // В приходе найденный товар не открывают, а добавляют строкой.
          existingLabel={forPurchase ? t('addToPurchase') : undefined}
          ownBarcode={product?.barcode}
          autoFocus={!isEdit}
          hint={
            isEdit
              ? product?.barcodeGenerated
                ? t('barcodeGenerated')
                : undefined
              : t('barcodeEmptyHint')
          }
        />

        <Input
          ref={nameRef}
          label={t('productName')}
          value={form.name}
          onChange={(event) => update('name', event.target.value)}
          error={errors.name}
        />

        <CategoryField
          value={form.categoryId}
          onChange={(categoryId) => update('categoryId', categoryId)}
        />

        {product ? (
          <ProductPhotos productId={product.id} initialPhotoIds={product.photoIds} />
        ) : (
          <PendingPhotos
            value={pendingPhotos}
            onChange={setPendingPhotos}
            onBusyChange={setPhotosBusy}
          />
        )}

        {/* Из прихода — только цена продажи и минимальный остаток, в один
            ряд: закупочную цену и количество вводят в строке прихода. */}
        <div className="grid grid-cols-2 gap-3">
          <Input
            label={t('sellPrice')}
            inputMode="decimal"
            value={form.price}
            onChange={(event) => update('price', event.target.value)}
            error={errors.price}
            placeholder="0.00"
          />

          {forPurchase ? (
            minStockField
          ) : (
            <Input
              label={t('costPrice')}
              inputMode="decimal"
              value={form.averageCost}
              onChange={(event) => update('averageCost', event.target.value)}
              placeholder="0.00"
              hint={marginPercent !== null ? `${t('margin')}: ${marginPercent}%` : undefined}
            />
          )}
        </div>

        {!forPurchase && (
          <div className="grid grid-cols-2 gap-3">
            {!isEdit && (
              <Input
                label={t('inStock')}
                type="number"
                inputMode="numeric"
                min={0}
                value={form.stock}
                onChange={(event) => update('stock', event.target.value)}
                placeholder="0"
              />
            )}

            {minStockField}
          </div>
        )}
      </div>
    </Dialog>
  );
}
