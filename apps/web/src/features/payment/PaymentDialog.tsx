import {
  AlertTriangle,
  Banknote,
  CreditCard,
  HandCoins,
  MessageSquareText,
  Minus,
  Phone,
  Plus,
  UserRound,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  debtCustomerSchema,
  formatMoney,
  normalizeTjPhone,
  parseMoney,
  type DebtCustomerInput,
  type Diram,
  type PaymentDto,
  type SmsLanguage,
} from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { localDate } from '@/shared/lib/local-date';
import { Button, Dialog, Input, Keypad, Money, SegmentedControl } from '@/shared/ui';
import { useActivePaymentChannels } from '@/entities/payment-channel/api';
import { useSettings } from '@/entities/settings/api';
import { BankLogo } from './bank-logo';
import { PaymentLabel } from './PaymentLabel';

export interface PaymentResult {
  /** С названием способа: оно нужно, чтобы показать чек ещё до ответа сервера. */
  payments: PaymentDto[];
  cashReceived?: Diram;
  /** Должник — только если часть чека уходит в долг. */
  customer?: DebtCustomerInput;
  /** Смс-чек покупателю — если кассир вписал телефон. */
  sms?: { phone: string; lang: SmsLanguage };
}

/**
 * Как платит покупатель: наличными, безналом, частями или в долг. Смешанная
 * оплата — отдельное состояние, а не галочка поверх: так кнопки сверху не
 * спорят с ней о том, какой способ сейчас главный.
 */
type Mode = 'CASH' | 'CASHLESS' | 'MIXED' | 'DEBT';

/** Чем платят сразу при покупке в долг, если платят. */
type PrepayMethod = 'CASH' | 'CASHLESS';

/**
 * Предлагает удобные купюры для расчёта сдачи.
 *
 * Покупатель редко даёт сумму без остатка: обычно он протягивает ближайшую
 * круглую купюру. Кнопки избавляют кассира от набора числа в самый нервный
 * момент продажи.
 */
function suggestCashAmounts(total: Diram): Diram[] {
  const suggestions = new Set<Diram>([total]);
  const somoni = total / 100;

  for (const step of [10, 50, 100, 200, 500]) {
    const rounded = Math.ceil(somoni / step) * step * 100;
    if (rounded > total) suggestions.add(rounded);
  }

  return [...suggestions].sort((a, b) => a - b).slice(0, 4);
}

const EMPTY_CUSTOMER = { name: '', phone: '', dueDate: '', note: '' };

export function PaymentDialog({
  open,
  onOpenChange,
  total,
  onConfirm,
  pending,
  initialCustomer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  total: Diram;
  onConfirm: (result: PaymentResult) => void;
  pending?: boolean;
  /**
   * Клиент, который уже известен: у заказа с сайта. Подставляется в долг и в
   * смс-чек — кассиру не нужно перепечатывать его имя и телефон.
   */
  initialCustomer?: { name: string; phone: string };
}) {
  const { t } = useTranslation();
  const { data: channels = [] } = useActivePaymentChannels();
  const { data: settings } = useSettings();
  /** Поле телефона — только когда смс действительно уйдёт. */
  const smsReady = settings?.smsReady ?? false;

  const [mode, setMode] = useState<Mode>('CASH');
  const [channelId, setChannelId] = useState<string | null>(null);
  /** Сколько платят наличными при смешанной оплате. Остальное — безнал. */
  const [cashPartText, setCashPartText] = useState('');
  const [cashReceivedText, setCashReceivedText] = useState('');
  const [customer, setCustomer] = useState(EMPTY_CUSTOMER);
  /** Сколько клиент платит сразу, беря остальное в долг. */
  const [prepaidText, setPrepaidText] = useState('');
  const [prepayMethod, setPrepayMethod] = useState<PrepayMethod>('CASH');
  /** Ошибки клиента показываются после первой попытки, а не с порога. */
  const [triedDebt, setTriedDebt] = useState(false);
  /** Смс-чек: раскрыт ли блок, номер и язык для этого покупателя. */
  const [smsOpen, setSmsOpen] = useState(false);
  const [smsPhone, setSmsPhone] = useState('');
  /** Номер вписан руками — тогда телефон должника его больше не подменяет. */
  const [smsTouched, setSmsTouched] = useState(false);
  const [smsLang, setSmsLang] = useState<SmsLanguage>('ru');

  useEffect(() => {
    if (!open) return;
    setMode('CASH');
    setChannelId(null);
    setCashPartText('');
    setCashReceivedText('');
    setCustomer(
      initialCustomer
        ? { ...EMPTY_CUSTOMER, name: initialCustomer.name, phone: initialCustomer.phone }
        : EMPTY_CUSTOMER,
    );
    setPrepaidText('');
    setPrepayMethod('CASH');
    setTriedDebt(false);
    setSmsOpen(Boolean(initialCustomer?.phone));
    setSmsPhone(initialCustomer?.phone ?? '');
    setSmsTouched(false);
    setSmsLang('ru');
    // Окно заполняется заново только при открытии; клиент заказа за это
    // время не меняется.
  }, [open]);

  /**
   * Выбранный банк берётся из действующего списка: если владелец скрыл его,
   * пока окно открыто, выбор снимается сам, и провести на него продажу нельзя.
   * Единственный способ выбран сразу — перепутать там нечего.
   */
  const channel =
    channels.find((item) => item.id === channelId) ??
    (channels.length === 1 ? channels[0] : undefined);

  const isDebt = mode === 'DEBT';
  const prepaid = isDebt ? Math.min(parseMoney(prepaidText) ?? 0, total) : 0;
  const debtDue = isDebt ? total - prepaid : 0;

  const cashPart = mode === 'MIXED' ? Math.min(parseMoney(cashPartText) ?? 0, total) : 0;
  const cashDue = isDebt
    ? prepayMethod === 'CASH'
      ? prepaid
      : 0
    : mode === 'CASH'
      ? total
      : cashPart;
  const cashlessDue = isDebt ? (prepayMethod === 'CASHLESS' ? prepaid : 0) : total - cashDue;
  const usesCashless = isDebt ? cashlessDue > 0 : mode !== 'CASH';

  const cashReceived = parseMoney(cashReceivedText) ?? 0;
  const change = cashReceived > 0 ? cashReceived - cashDue : 0;
  const cashSuggestions = useMemo(() => suggestCashAmounts(cashDue), [cashDue]);

  // Клиент проверяется той же схемой, что и на сервере: форма не может
  // пропустить то, что сервер потом отвергнет.
  const parsedCustomer = debtCustomerSchema.safeParse({
    name: customer.name,
    phone: customer.phone,
    ...(customer.dueDate ? { dueDate: customer.dueDate } : {}),
    ...(customer.note.trim() ? { note: customer.note } : {}),
  });
  // Схема отдаёт тексты по-русски, а кассир мог выбрать таджикский —
  // поэтому показывается свой перевод по имени поля.
  const invalidFields = new Set(
    parsedCustomer.success ? [] : parsedCustomer.error.issues.map((issue) => String(issue.path[0])),
  );
  const dueInPast = Boolean(customer.dueDate) && customer.dueDate < localDate();
  const prepaidTooMuch = isDebt && prepaid >= total;

  const needsCashInput = cashDue > 0;
  const notEnoughCash = needsCashInput && cashReceived > 0 && cashReceived < cashDue;
  const mixedInvalid = mode === 'MIXED' && (cashPart <= 0 || cashlessDue <= 0);
  const channelMissing = usesCashless && !channel;
  const debtInvalid = isDebt && (!parsedCustomer.success || dueInPast || prepaidTooMuch);

  // Смс-чек: пока номер не вписан руками, в долг он берётся у должника.
  const smsValue = smsTouched || !isDebt ? smsPhone : customer.phone || smsPhone;
  const smsNormalized = smsReady && smsOpen ? normalizeTjPhone(smsValue) : null;
  const smsWrong = smsReady && smsOpen && smsValue.trim() !== '' && !smsNormalized;
  // Оплату держит только номер, вписанный руками. Подставленный номер
  // клиента заказа, если он не годится для смс, лишь подписывается — смс
  // тогда не уйдёт. Номер должника, пока его набирают, не подписывается.
  const smsInvalid = smsWrong && smsTouched;
  const smsHintError = smsWrong && (smsTouched || !isDebt);

  const canConfirm =
    total > 0 && !notEnoughCash && !mixedInvalid && !channelMissing && !debtInvalid && !smsInvalid;

  function selectMode(next: Mode) {
    setMode(next);
    setCashReceivedText('');
  }

  function updateCustomer(field: keyof typeof EMPTY_CUSTOMER, value: string) {
    setCustomer((current) => ({ ...current, [field]: value }));
  }

  function handleConfirm() {
    if (isDebt) setTriedDebt(true);
    if (!canConfirm) return;

    const cashless: PaymentDto | null =
      usesCashless && channel && cashlessDue > 0
        ? {
            method: 'CASHLESS',
            amount: cashlessDue,
            channelId: channel.id,
            channelName: channel.name,
          }
        : null;
    const cash: PaymentDto | null =
      cashDue > 0 ? { method: 'CASH', amount: cashDue, channelId: null, channelName: null } : null;
    const debt: PaymentDto | null =
      debtDue > 0 ? { method: 'DEBT', amount: debtDue, channelId: null, channelName: null } : null;

    onConfirm({
      payments: [cash, cashless, debt].filter((payment): payment is PaymentDto => payment !== null),
      ...(needsCashInput && cashReceived > 0 ? { cashReceived } : {}),
      ...(isDebt && parsedCustomer.success ? { customer: parsedCustomer.data } : {}),
      ...(smsNormalized ? { sms: { phone: smsNormalized, lang: smsLang } } : {}),
    });
  }

  const modeButton = (value: Exclude<Mode, 'MIXED'>) => {
    const Icon = value === 'CASH' ? Banknote : value === 'CASHLESS' ? CreditCard : HandCoins;
    const active = mode === value;
    const disabled = value === 'CASHLESS' && channels.length === 0;

    return (
      <button
        key={value}
        type="button"
        aria-pressed={active}
        disabled={disabled}
        onClick={() => selectMode(value)}
        className={cn(
          'flex h-24 min-w-0 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border px-1',
          'text-sm font-semibold transition-all duration-200 active:scale-95',
          'disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100',
          active
            ? 'border-brand-2/60 bg-satin text-text shadow-glow-brand'
            : 'border-border-base bg-surface text-text-muted shadow-card hover:border-border-strong',
        )}
      >
        {/* Иконка в круге: у выбранного способа круг заливается фирменным
            градиентом — выбор виден издалека. */}
        <span
          className={cn(
            'flex size-10 items-center justify-center rounded-full border transition-all duration-300',
            active
              ? 'scale-110 border-brand-2/50 bg-brand-gradient text-on-brand shadow-glow-brand'
              : 'border-border-base bg-bg',
          )}
        >
          <Icon className="size-5" />
        </span>
        <span className="max-w-full truncate">
          {value === 'CASH' ? t('cash') : value === 'CASHLESS' ? t('cashless') : t('toDebt')}
        </span>
      </button>
    );
  };

  const channelButtons = usesCashless && channels.length > 0 && (
    // Куда пришли деньги. Выбор обязателен: вечером безнал сверяется с
    // выпиской каждого банка отдельно.
    <div
      role="group"
      aria-label={t('chooseChannel')}
      className="flex flex-col gap-3 animate-in-fade"
    >
      <p className="text-sm font-medium text-text-muted">{t('chooseChannel')}</p>
      <div className="grid grid-cols-2 gap-3">
        {channels.map((item) => {
          const active = channel?.id === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => setChannelId(item.id)}
              className={cn(
                'flex h-14 min-w-0 cursor-pointer items-center justify-center gap-2.5 rounded-2xl border px-3',
                'text-base font-semibold transition-all duration-200 active:scale-95',
                active
                  ? 'border-brand-2/60 bg-satin text-text shadow-glow-brand'
                  : channelMissing
                    ? 'border-warning/60 bg-surface text-text shadow-card hover:border-warning'
                    : 'border-border-base bg-surface text-text shadow-card hover:border-border-strong',
              )}
            >
              <BankLogo name={item.name} className="size-8" />
              <span className="truncate">{item.name}</span>
            </button>
          );
        })}
      </div>

      {channelMissing && (
        <p role="alert" className="flex items-center gap-2 text-sm font-semibold text-warning">
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          {t('channelRequired')}
        </p>
      )}
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('payment')}
      size="md"
      footer={
        <div className="flex flex-col gap-3">
          {needsCashInput && (
            <div
              className={cn(
                'flex items-baseline justify-between rounded-2xl px-4 py-3 transition-colors duration-300',
                notEnoughCash ? 'bg-danger-soft' : change > 0 ? 'bg-success-soft' : 'bg-bg-subtle',
              )}
            >
              <span className="text-base font-semibold text-text-muted">{t('change')}</span>
              {/* При нехватке показывается, сколько недостаёт, со знаком минус:
                  кассир сразу называет покупателю недостающую сумму. */}
              <Money
                value={notEnoughCash ? change : Math.max(0, change)}
                size="xl"
                tone={notEnoughCash ? 'danger' : change > 0 ? 'success' : 'default'}
                animate
              />
            </div>
          )}

          <Button
            variant="pay"
            size="xl"
            block
            loading={pending}
            // Долг проверяется по нажатию: иначе кнопка молча не нажималась
            // бы, а кассир не видел бы, какого поля не хватает.
            disabled={isDebt ? false : !canConfirm}
            onClick={handleConfirm}
          >
            {isDebt
              ? `${t('toDebt')} · ${formatMoney(debtDue, { withCurrency: true })}`
              : `${t('pay')} · ${formatMoney(total, { withCurrency: true })}`}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        {/* Итог — на атласе шампанского с золотой кромкой: главное число
            окна, антиквой витрины. На телефоне ниже: первый ряд цифр
            клавиатуры должен быть виден над подвалом без прокрутки. */}
        <div className="flex items-baseline justify-between gap-3 rounded-2xl bg-satin px-5 py-3 hairline-gold sm:py-5">
          <span className="text-base font-semibold text-brand-text">{t('total')}</span>
          <Money value={total} size="hero" className="text-[2.25rem] sm:text-[3.5rem]" />
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-text-muted">{t('payment')}</p>
          <div className="grid grid-cols-3 gap-3">
            {modeButton('CASH')}
            {modeButton('CASHLESS')}
            {modeButton('DEBT')}
          </div>
        </div>

        {!isDebt && (
          <button
            type="button"
            aria-pressed={mode === 'MIXED'}
            disabled={channels.length === 0}
            onClick={() => selectMode(mode === 'MIXED' ? 'CASH' : 'MIXED')}
            className={cn(
              'flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed text-sm font-semibold transition-colors',
              'disabled:cursor-not-allowed disabled:opacity-45',
              mode === 'MIXED'
                ? 'border-brand bg-brand-soft text-brand-text'
                : 'border-border-strong text-text-muted hover:border-brand hover:text-brand-text',
            )}
          >
            {mode === 'MIXED' ? (
              <Minus className="size-4" aria-hidden />
            ) : (
              <Plus className="size-4" aria-hidden />
            )}
            {t('cashAndCashless')}
          </button>
        )}

        {channels.length === 0 && !isDebt && (
          <p className="text-sm text-text-muted">{t('noChannels')}</p>
        )}

        {/* Смс-чек покупателю. Свёрнут, пока не нужен: большинство покупок
            проходит без него, и окно оплаты не должно становиться длиннее. */}
        {smsReady && (
          <div className="flex flex-col gap-3" data-testid="sms-receipt">
            <button
              type="button"
              aria-expanded={smsOpen}
              onClick={() => {
                setSmsOpen((current) => !current);
                setSmsPhone('');
                setSmsTouched(false);
              }}
              className={cn(
                'flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed text-sm font-semibold transition-colors',
                smsOpen
                  ? 'border-brand bg-brand-soft text-brand-text'
                  : 'border-border-strong text-text-muted hover:border-brand hover:text-brand-text',
              )}
            >
              <MessageSquareText className="size-4" aria-hidden />
              {t('smsReceipt')}
            </button>

            {smsOpen && (
              <div className="flex flex-col gap-3 rounded-2xl border border-border-base bg-bg/70 p-4 animate-in-fade sm:flex-row sm:items-start">
                <Input
                  label={t('smsPhoneLabel')}
                  type="tel"
                  inputMode="tel"
                  value={smsValue}
                  onChange={(event) => {
                    setSmsTouched(true);
                    setSmsPhone(event.target.value);
                  }}
                  autoComplete="off"
                  placeholder="+992"
                  leading={<Phone />}
                  hint={t('smsPhoneHint')}
                  error={smsHintError ? t('smsPhoneInvalid') : undefined}
                />
                <div
                  role="group"
                  aria-label={t('smsLanguage')}
                  className="flex shrink-0 flex-col gap-1.5 sm:w-32"
                >
                  <span className="text-sm font-medium text-text-muted">{t('smsLanguage')}</span>
                  <SegmentedControl
                    value={smsLang}
                    onChange={setSmsLang}
                    options={[
                      { value: 'ru', label: 'РУ' },
                      { value: 'tj', label: 'TJ' },
                    ]}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {isDebt && (
          <div className="flex flex-col gap-4 animate-in-fade" data-testid="debt-form">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label={t('customerName')}
                value={customer.name}
                onChange={(event) => updateCustomer('name', event.target.value)}
                autoComplete="off"
                leading={<UserRound />}
                error={triedDebt && invalidFields.has('name') ? t('debtNameRequired') : undefined}
              />
              <Input
                label={t('customerPhone')}
                type="tel"
                inputMode="tel"
                value={customer.phone}
                onChange={(event) => updateCustomer('phone', event.target.value)}
                autoComplete="off"
                placeholder="+992"
                leading={<Phone />}
                error={triedDebt && invalidFields.has('phone') ? t('debtPhoneRequired') : undefined}
              />
              <Input
                label={`${t('debtDueDate')} · ${t('optional')}`}
                type="date"
                min={localDate()}
                value={customer.dueDate}
                onChange={(event) => updateCustomer('dueDate', event.target.value)}
                error={dueInPast ? t('debtDuePast') : undefined}
              />
              <Input
                label={`${t('debtNote')} · ${t('optional')}`}
                value={customer.note}
                onChange={(event) => updateCustomer('note', event.target.value)}
                maxLength={240}
                autoComplete="off"
              />
            </div>

            <div className="flex flex-col gap-3 rounded-2xl border border-border-base bg-bg/70 p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-text">{t('debtPrepaid')}</span>
                  <span className="block text-xs text-text-muted">{t('debtPrepaidHint')}</span>
                </span>
                <input
                  inputMode="decimal"
                  value={prepaidText}
                  onChange={(event) => {
                    setPrepaidText(event.target.value);
                    setCashReceivedText('');
                  }}
                  placeholder="0.00"
                  aria-label={t('debtPrepaid')}
                  className={cn(
                    'h-12 w-32 shrink-0 rounded-xl border border-border-base bg-surface px-3 text-right',
                    'text-xl font-bold nums text-text',
                    'focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25',
                    prepaidTooMuch && 'border-danger focus:border-danger focus:ring-danger/25',
                  )}
                />
              </div>

              {prepaid > 0 && !prepaidTooMuch && (
                <div className="grid grid-cols-2 gap-2" role="group" aria-label={t('debtPrepaid')}>
                  {(['CASH', 'CASHLESS'] as const).map((method) => (
                    <button
                      key={method}
                      type="button"
                      aria-pressed={prepayMethod === method}
                      disabled={method === 'CASHLESS' && channels.length === 0}
                      onClick={() => {
                        setPrepayMethod(method);
                        setCashReceivedText('');
                      }}
                      className={cn(
                        'h-11 cursor-pointer rounded-xl border text-sm font-semibold transition-colors',
                        'disabled:cursor-not-allowed disabled:opacity-45',
                        prepayMethod === method
                          ? 'border-brand bg-brand-soft text-brand-text'
                          : 'border-border-base bg-surface text-text-muted hover:border-border-strong',
                      )}
                    >
                      {method === 'CASH' ? t('cash') : t('cashless')}
                    </button>
                  ))}
                </div>
              )}

              {prepaidTooMuch && (
                <p role="alert" className="text-sm font-semibold text-danger">
                  {t('debtPrepaidTooMuch')}
                </p>
              )}

              <div className="flex items-baseline justify-between gap-3 border-t border-border-base pt-3">
                <span className="text-base font-semibold text-text">{t('toDebt')}</span>
                <Money value={Math.max(0, debtDue)} size="xl" tone="danger" />
              </div>
            </div>
          </div>
        )}

        {channelButtons}

        {mode === 'MIXED' && (
          <div className="flex flex-col gap-3 rounded-2xl border border-border-base bg-bg/70 p-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-text-muted">{t('cashPart')}</span>
              <input
                inputMode="decimal"
                value={cashPartText}
                onChange={(event) => {
                  setCashPartText(event.target.value);
                  setCashReceivedText('');
                }}
                placeholder="0.00"
                aria-label={t('cashPart')}
                className={cn(
                  'h-12 w-36 rounded-xl border border-border-base bg-surface px-3 text-right',
                  'text-xl font-bold nums text-text',
                  'focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25',
                )}
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <PaymentLabel
                payment={{ method: 'CASHLESS', channelName: channel?.name ?? null }}
                className="text-sm font-medium text-text-muted"
              />
              <Money value={Math.max(0, cashlessDue)} size="lg" />
            </div>
          </div>
        )}

        {needsCashInput && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-text-muted">{t('received')}</span>
              <input
                inputMode="decimal"
                value={cashReceivedText}
                onChange={(event) => setCashReceivedText(event.target.value)}
                placeholder={formatMoney(cashDue, { grouping: false })}
                aria-label={t('received')}
                className={cn(
                  'h-14 w-44 rounded-xl border border-border-base bg-bg-subtle/80 px-3 text-right',
                  'money-display text-[1.75rem] text-text transition-[border-color,box-shadow,background-color] duration-200',
                  'focus:border-brand-2 focus:bg-surface-raised focus:outline-none focus:ring-4 focus:ring-brand/30',
                  notEnoughCash && 'border-danger focus:border-danger focus:ring-danger/25',
                )}
              />
            </div>

            <div className="grid grid-cols-4 gap-3">
              {cashSuggestions.map((amount) => (
                <Button
                  key={amount}
                  variant="secondary"
                  size="lg"
                  onClick={() => setCashReceivedText(formatMoney(amount, { grouping: false }))}
                  className="nums text-base"
                >
                  {formatMoney(amount, { showDirams: false, grouping: false })}
                </Button>
              ))}
            </div>

            {/* Своя клавиатура: системная на телефоне закрыла бы сумму сдачи,
                ради которой кассир сюда и смотрит. В долг вводят имя и
                телефон — там нужна обычная клавиатура. */}
            {!isDebt && (
              <Keypad
                className="sm:hidden"
                onDigit={(digit) => setCashReceivedText((current) => current + digit)}
                onBackspace={() => setCashReceivedText((current) => current.slice(0, -1))}
                extraKey={{
                  label: '.',
                  onPress: () =>
                    setCashReceivedText((current) =>
                      current.includes('.') ? current : `${current || '0'}.`,
                    ),
                }}
              />
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
