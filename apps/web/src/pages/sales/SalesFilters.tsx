import type { PaymentMethod } from '@chrono/shared';
import { useTranslation, type TranslationKey } from '@/shared/lib/i18n';
import { localDate } from '@/shared/lib/local-date';
import { countLabel } from '@/shared/lib/plural';
import { Chip, ChipRow, Input, Money, Skeleton } from '@/shared/ui';
import { usePaymentChannels } from '@/entities/payment-channel/api';
import { BankLogo } from '@/features/payment/bank-logo';

export type PeriodPreset = 'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom';

export interface SalesFilterState {
  preset: PeriodPreset;
  /** Свой период — местные даты; используются только при preset = custom. */
  from: string;
  to: string;
  method: PaymentMethod | null;
  channelId: string | null;
}

export function defaultSalesFilters(): SalesFilterState {
  return { preset: 'all', from: localDate(), to: localDate(), method: null, channelId: null };
}

/** Границы периода для запроса. «Всё время» — без границ. */
export function periodRange(state: SalesFilterState): { from?: string; to?: string } {
  switch (state.preset) {
    case 'today':
      return { from: localDate(), to: localDate() };
    case 'yesterday':
      return { from: localDate(-1), to: localDate(-1) };
    case 'week':
      return { from: localDate(-6), to: localDate() };
    case 'month':
      return { from: localDate(-29), to: localDate() };
    case 'custom': {
      if (!state.from || !state.to) return {};
      // Даты, набранные в обратном порядке, просто меняются местами.
      return state.from <= state.to
        ? { from: state.from, to: state.to }
        : { from: state.to, to: state.from };
    }
    default:
      return {};
  }
}

export function isFiltered(state: SalesFilterState): boolean {
  return state.preset !== 'all' || state.method !== null;
}

const PRESETS: Array<{ value: PeriodPreset; label: TranslationKey }> = [
  { value: 'today', label: 'today' },
  { value: 'yesterday', label: 'yesterday' },
  { value: 'week', label: 'last7Days' },
  { value: 'month', label: 'month' },
  { value: 'all', label: 'allTime' },
  { value: 'custom', label: 'customPeriod' },
];

const METHODS: Array<{ value: PaymentMethod | null; label: TranslationKey }> = [
  { value: null, label: 'allMethods' },
  { value: 'CASH', label: 'cash' },
  { value: 'CASHLESS', label: 'cashless' },
  { value: 'DEBT', label: 'toDebt' },
];

/**
 * Фильтры истории продаж: период, способ оплаты и банк. Под ними — сколько
 * чеков найдено и на какую сумму; считает сервер по всем подходящим чекам,
 * а не только по странице на экране.
 */
export function SalesFilters({
  value,
  onChange,
  summary,
}: {
  value: SalesFilterState;
  onChange: (next: SalesFilterState) => void;
  summary: { count: number; total: number } | undefined;
}) {
  const { t, language } = useTranslation();
  const { data: channels = [] } = usePaymentChannels();
  const set = (patch: Partial<SalesFilterState>) => onChange({ ...value, ...patch });
  const today = localDate();

  return (
    <div className="flex flex-col gap-3" data-testid="sales-filters">
      <ChipRow label={t('period')}>
        {PRESETS.map((preset) => (
          <Chip
            key={preset.value}
            active={value.preset === preset.value}
            onClick={() => set({ preset: preset.value })}
          >
            {t(preset.label)}
          </Chip>
        ))}
      </ChipRow>

      {value.preset === 'custom' && (
        <div className="grid grid-cols-2 gap-3 sm:max-w-md animate-in-fade">
          <Input
            type="date"
            label={t('periodFrom')}
            value={value.from}
            max={value.to || today}
            onChange={(event) => set({ from: event.target.value })}
          />
          <Input
            type="date"
            label={t('periodTo')}
            value={value.to}
            min={value.from}
            max={today}
            onChange={(event) => set({ to: event.target.value })}
          />
        </div>
      )}

      <ChipRow label={t('paymentFilter')}>
        {METHODS.map((method) => (
          <Chip
            key={method.value ?? 'all'}
            active={value.method === method.value}
            onClick={() => set({ method: method.value, channelId: null })}
          >
            {t(method.label)}
          </Chip>
        ))}
      </ChipRow>

      {/* Банк — уточнение безнала: вечером безнал сверяют с выпиской каждого
          банка отдельно. */}
      {value.method === 'CASHLESS' && channels.length > 0 && (
        <ChipRow label={t('chooseChannel')}>
          <Chip active={value.channelId === null} onClick={() => set({ channelId: null })}>
            {t('allBanks')}
          </Chip>
          {channels.map((channel) => (
            <Chip
              key={channel.id}
              active={value.channelId === channel.id}
              onClick={() => set({ channelId: channel.id })}
            >
              <BankLogo name={channel.name} className="-ml-1.5 size-6" />
              {channel.name}
            </Chip>
          ))}
        </ChipRow>
      )}

      <div
        className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-text-muted"
        data-testid="sales-summary"
        aria-live="polite"
      >
        {summary ? (
          <>
            <span>
              {t('salesFound')}:{' '}
              <b className="font-semibold text-text">
                {countLabel(summary.count, language, { ru: ['чек', 'чека', 'чеков'], tj: 'чек' })}
              </b>
            </span>
            <span aria-hidden>·</span>
            <Money value={summary.total} currency className="font-semibold text-text" />
            {isFiltered(value) && (
              <button
                type="button"
                onClick={() => onChange(defaultSalesFilters())}
                className="ml-auto cursor-pointer font-semibold text-brand-text underline-offset-2 hover:underline"
              >
                {t('resetFilters')}
              </button>
            )}
          </>
        ) : (
          <Skeleton className="h-5 w-48" />
        )}
      </div>
    </div>
  );
}
