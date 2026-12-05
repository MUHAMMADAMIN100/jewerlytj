import { useState } from 'react';
import {
  CheckCircle2,
  MessageSquareText,
  Phone,
  RefreshCw,
  Send,
  TriangleAlert,
} from 'lucide-react';
import {
  formatTjPhone,
  normalizeTjPhone,
  type SmsLanguage,
  type SmsMessageDto,
} from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useTranslation, type TranslationKey } from '@/shared/lib/i18n';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Input,
  SegmentedControl,
  Skeleton,
  Switch,
  toast,
} from '@/shared/ui';
import { useSettings } from '@/entities/settings/api';
import { useSendTestSms, useSmsStatus, useUpdateSmsSettings } from '@/entities/sms/api';

const STATUS_LABEL: Record<SmsMessageDto['status'], TranslationKey> = {
  QUEUED: 'smsStatusQueued',
  SENT: 'smsStatusSent',
  DELIVERED: 'smsStatusDelivered',
  FAILED: 'smsStatusFailed',
};

const STATUS_TONE: Record<SmsMessageDto['status'], 'neutral' | 'brand' | 'success' | 'danger'> = {
  QUEUED: 'neutral',
  SENT: 'brand',
  DELIVERED: 'success',
  FAILED: 'danger',
};

/**
 * Имя отправителя — точно как в payom. Если payom отдал список одобренных
 * имён, они лежат под полем: нажатие подставляет имя.
 */
function SenderNameField({
  saved,
  approved,
  busy,
  onSave,
}: {
  saved: string | null;
  approved: string[];
  busy: boolean;
  onSave: (senderName: string | null) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(saved ?? '');
  const trimmed = draft.trim();
  const changed = trimmed !== (saved ?? '');

  return (
    <div className="flex flex-col gap-2" data-testid="sms-sender">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Input
          label={t('smsSender')}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Chrono.tj"
          maxLength={40}
          autoComplete="off"
        />
        <Button
          variant="secondary"
          size="lg"
          disabled={!changed}
          loading={busy}
          onClick={() => onSave(trimmed || null)}
          className="sm:shrink-0"
          data-testid="sms-sender-save"
        >
          {t('save')}
        </Button>
      </div>
      {approved.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {approved.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => setDraft(name)}
              className="h-9 cursor-pointer rounded-full border border-border-base bg-surface px-3 text-sm font-semibold text-text transition-colors hover:border-brand/40"
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <span className="text-sm text-text-muted">{t('smsSenderHint')}</span>
    </div>
  );
}

/**
 * Смс-чеки через payom.tj.
 *
 * Сверху — пускает ли payom сервер и сколько денег на счету: это
 * спрашивается у payom прямо сейчас, и если он не пускает, видно почему.
 * Ниже — включить смс-чеки, вписать одобренное имя отправителя, отправить
 * пробную смс себе и посмотреть последние смс.
 */
export function SmsSettingsCard() {
  const { t } = useTranslation();
  const { data: status, isLoading, isFetching, refetch } = useSmsStatus();
  const { data: settings } = useSettings();
  const updateSms = useUpdateSmsSettings();
  const sendTest = useSendTestSms();

  const [testPhone, setTestPhone] = useState('');
  const [testLang, setTestLang] = useState<SmsLanguage>('ru');
  const [triedTest, setTriedTest] = useState(false);

  if (isLoading || !status) return <Skeleton className="h-96 w-full rounded-2xl" />;

  async function save(patch: { enabled?: boolean; senderName?: string | null }) {
    if (!status) return;
    try {
      await updateSms.mutateAsync({
        enabled: patch.enabled ?? status.enabled,
        senderName: patch.senderName !== undefined ? patch.senderName : status.senderName,
      });
      toast.success(t('saved'));
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  const testNormalized = normalizeTjPhone(testPhone);
  async function handleTest() {
    setTriedTest(true);
    if (!testNormalized) return;
    try {
      const message = await sendTest.mutateAsync({ phone: testNormalized, lang: testLang });
      if (message.status === 'FAILED') {
        toast.error(message.error ?? t('smsStatusFailed'));
      } else {
        toast.success(t('smsTestSent'));
      }
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settingsSms')}</CardTitle>
        <MessageSquareText className="size-5 text-text-faint" />
      </CardHeader>
      <CardBody className="flex flex-col gap-5" data-testid="sms-settings">
        {/* Подключение */}
        <div
          className={cn(
            'flex items-start gap-3 rounded-2xl px-4 py-3',
            status.reachable ? 'bg-success-soft' : 'bg-danger-soft',
          )}
          data-testid="sms-connection"
        >
          {status.reachable ? (
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
          ) : (
            <TriangleAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden />
          )}
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                'block text-[15px] font-semibold',
                status.reachable ? 'text-success' : 'text-danger',
              )}
            >
              {status.reachable ? t('smsConnected') : t('smsNotConnected')}
            </span>
            {status.reachable ? (
              <span className="block text-sm text-text nums" data-testid="sms-balance">
                {t('smsBalance')}: {status.balance ?? '—'} {status.currency ?? ''}
              </span>
            ) : (
              <span className="block text-sm text-text">{status.error}</span>
            )}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('smsRefresh')}
            onClick={() => void refetch()}
            className="-my-1 -mr-2 shrink-0"
          >
            <RefreshCw className={cn(isFetching && 'animate-spin')} />
          </Button>
        </div>

        <Switch
          checked={status.enabled}
          onCheckedChange={(enabled) => void save({ enabled })}
          label={t('smsEnabledLabel')}
          hint={t('smsEnabledHint')}
          disabled={updateSms.isPending}
        />

        {/* Имя отправителя — руками: payom не отдаёт список имён токену
            кассы. Поле сбрасывается к сохранённому, когда то меняется. */}
        <SenderNameField
          key={status.senderName ?? ''}
          saved={status.senderName}
          approved={status.senderNames}
          busy={updateSms.isPending}
          onSave={(senderName) => void save({ senderName })}
        />

        {/* Готовность для кассы: так же её видит окно оплаты. */}
        <p
          className={cn(
            'rounded-2xl px-4 py-3 text-sm font-semibold',
            settings?.smsReady ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning',
          )}
          data-testid="sms-ready"
        >
          {settings?.smsReady ? t('smsReadyNote') : t('smsNotReadyNote')}
        </p>

        {/* Пробная смс */}
        <div className="flex flex-col gap-3 border-t border-border-base pt-5">
          <div>
            <p className="text-[15px] font-semibold text-text">{t('smsTest')}</p>
            <p className="text-sm text-text-muted">{t('smsTestHint')}</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <Input
              aria-label={t('smsPhoneLabel')}
              type="tel"
              inputMode="tel"
              value={testPhone}
              onChange={(event) => setTestPhone(event.target.value)}
              placeholder="+992"
              autoComplete="off"
              leading={<Phone />}
              error={triedTest && !testNormalized ? t('smsPhoneInvalid') : undefined}
            />
            <div className="flex shrink-0 gap-3">
              <SegmentedControl
                value={testLang}
                onChange={setTestLang}
                className="w-28"
                options={[
                  { value: 'ru', label: 'РУ' },
                  { value: 'tj', label: 'TJ' },
                ]}
              />
              <Button
                variant="secondary"
                size="lg"
                loading={sendTest.isPending}
                onClick={() => void handleTest()}
                data-testid="sms-test-send"
              >
                <Send />
                {t('smsTestSend')}
              </Button>
            </div>
          </div>
        </div>

        {/* Журнал */}
        <div className="flex flex-col gap-3 border-t border-border-base pt-5">
          <p className="text-[15px] font-semibold text-text">{t('smsJournal')}</p>
          {status.recent.length === 0 ? (
            <p className="text-sm text-text-muted">{t('smsJournalEmpty')}</p>
          ) : (
            <ul
              className="flex flex-col divide-y divide-border-base rounded-2xl border border-border-base/70"
              data-testid="sms-journal"
            >
              {status.recent.map((message) => (
                <li key={message.id} className="flex flex-col gap-1 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-text nums">
                      {formatTjPhone(message.phone)}
                    </span>
                    <Badge tone={STATUS_TONE[message.status]}>
                      {t(STATUS_LABEL[message.status])}
                    </Badge>
                  </div>
                  <p className="text-sm text-text-muted">{message.text}</p>
                  <p className="text-xs text-text-faint nums">
                    {new Date(message.createdAt).toLocaleString('ru-RU', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    {message.saleNumber !== null
                      ? ` · ${t('receiptNumber')} ${message.saleNumber}`
                      : ` · ${t('smsTestLabel')}`}
                  </p>
                  {message.status === 'FAILED' && message.error && (
                    <p className="text-xs font-semibold text-danger">{message.error}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
