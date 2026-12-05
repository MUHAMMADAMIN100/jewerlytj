import { useState } from 'react';
import { ReceiptText, Store } from 'lucide-react';
import { describeError } from '@/shared/api/client';
import { useTranslation } from '@/shared/lib/i18n';
import type { SettingsDto } from '@chrono/shared';
import { Button, Card, CardBody, CardHeader, CardTitle, Input, Skeleton, toast } from '@/shared/ui';
import { useSettings, useUpdateSettings } from '@/entities/settings/api';

interface SettingsForm {
  storeName: string;
  storeAddress: string;
  storePhone: string;
  receiptFooter: string;
  maxDiscountPercent: string;
  lowStockThreshold: string;
}

/** Форма из сохранённых настроек: суммы в процентах и штуках — строками. */
function toForm(settings: SettingsDto): SettingsForm {
  return {
    storeName: settings.storeName,
    storeAddress: settings.storeAddress,
    storePhone: settings.storePhone,
    receiptFooter: settings.receiptFooter,
    maxDiscountPercent: String(settings.cashierMaxDiscountBasisPoints / 100),
    lowStockThreshold: String(settings.lowStockThreshold),
  };
}

/**
 * Настройки магазина — одна из двух частей: «Магазин» (название, адрес,
 * телефон) или «Чек и лимиты» (подпись в чеке, скидка кассира, порог).
 *
 * Форма появляется, только когда настройки загружены, и заполняется один
 * раз. Раньше поля были пустыми до ответа сервера и перезаполнялись при
 * каждом новом чтении: набранное в первые мгновения склеивалось с
 * пришедшим, а несохранённые правки пропадали.
 */
export function StoreSettingsCard({ part }: { part: 'store' | 'receipt' }) {
  const { data: settings } = useSettings();
  if (!settings) return <Skeleton className="h-72 w-full rounded-2xl" />;
  return <StoreSettingsForm part={part} settings={settings} />;
}

function StoreSettingsForm({
  part,
  settings,
}: {
  part: 'store' | 'receipt';
  settings: SettingsDto;
}) {
  const { t } = useTranslation();
  const updateSettings = useUpdateSettings();
  const [form, setForm] = useState<SettingsForm>(() => toForm(settings));

  function update<K extends keyof SettingsForm>(key: K, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function handleSave() {
    // Сервер принимает настройки целиком. Поля другой части берутся из
    // сохранённых сейчас, а не из формы: их мог поменять кто-то другой.
    const saved = toForm(settings);
    const own =
      part === 'store'
        ? {
            ...saved,
            storeName: form.storeName,
            storeAddress: form.storeAddress,
            storePhone: form.storePhone,
          }
        : {
            ...saved,
            receiptFooter: form.receiptFooter,
            maxDiscountPercent: form.maxDiscountPercent,
            lowStockThreshold: form.lowStockThreshold,
          };
    try {
      await updateSettings.mutateAsync({
        storeName: own.storeName.trim(),
        storeAddress: own.storeAddress.trim(),
        storePhone: own.storePhone.trim(),
        receiptFooter: own.receiptFooter.trim(),
        cashierMaxDiscountBasisPoints: Math.round(Number(own.maxDiscountPercent) * 100) || 0,
        lowStockThreshold: Number(own.lowStockThreshold) || 0,
      });
      toast.success(t('saved'));
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{part === 'store' ? t('store') : t('settingsReceipt')}</CardTitle>
        {part === 'store' ? (
          <Store className="size-5 text-text-faint" />
        ) : (
          <ReceiptText className="size-5 text-text-faint" />
        )}
      </CardHeader>
      <CardBody className="flex flex-col gap-4">
        {part === 'store' ? (
          <>
            <Input
              label={t('storeName')}
              value={form.storeName}
              onChange={(event) => update('storeName', event.target.value)}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label={t('storeAddress')}
                value={form.storeAddress}
                onChange={(event) => update('storeAddress', event.target.value)}
              />
              <Input
                label={t('storePhone')}
                value={form.storePhone}
                onChange={(event) => update('storePhone', event.target.value)}
              />
            </div>
          </>
        ) : (
          <>
            <Input
              label={t('receiptFooter')}
              value={form.receiptFooter}
              onChange={(event) => update('receiptFooter', event.target.value)}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label={t('maxDiscount')}
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={form.maxDiscountPercent}
                onChange={(event) => update('maxDiscountPercent', event.target.value)}
                trailing={<span className="font-bold">%</span>}
              />
              <Input
                label={t('lowStockThreshold')}
                type="number"
                inputMode="numeric"
                min={0}
                value={form.lowStockThreshold}
                onChange={(event) => update('lowStockThreshold', event.target.value)}
                trailing={<span className="text-sm">{t('pieces')}</span>}
              />
            </div>
          </>
        )}

        <Button
          variant="primary"
          size="lg"
          block
          loading={updateSettings.isPending}
          onClick={() => void handleSave()}
        >
          {t('save')}
        </Button>
      </CardBody>
    </Card>
  );
}
