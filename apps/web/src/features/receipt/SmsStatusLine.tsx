import { CheckCheck, Loader2, MessageSquareText, TriangleAlert } from 'lucide-react';
import { formatTjPhone, type SaleSmsInfo } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { useTranslation, type TranslationKey } from '@/shared/lib/i18n';

const LABEL: Record<SaleSmsInfo['status'], TranslationKey> = {
  QUEUED: 'smsStatusQueued',
  SENT: 'smsStatusSent',
  DELIVERED: 'smsStatusDelivered',
  FAILED: 'smsStatusFailed',
};

/**
 * Судьба смс-чека под чеком: куда ушёл и дошёл ли. Не уходит на печать —
 * это для кассира, а не для покупателя.
 */
export function SmsStatusLine({ sms, className }: { sms: SaleSmsInfo; className?: string }) {
  const { t } = useTranslation();
  const Icon =
    sms.status === 'DELIVERED'
      ? CheckCheck
      : sms.status === 'FAILED'
        ? TriangleAlert
        : sms.status === 'QUEUED'
          ? Loader2
          : MessageSquareText;

  return (
    <div
      data-testid="sms-status"
      data-status={sms.status}
      role="status"
      className={cn(
        'flex items-start gap-3 rounded-2xl px-4 py-3 text-sm',
        sms.status === 'FAILED'
          ? 'bg-danger-soft text-danger'
          : sms.status === 'DELIVERED'
            ? 'bg-success-soft text-success'
            : 'bg-bg-subtle text-text-muted',
        className,
      )}
    >
      <Icon
        className={cn('mt-0.5 size-4 shrink-0', sms.status === 'QUEUED' && 'animate-spin')}
        aria-hidden
      />
      <span className="min-w-0">
        <span className="block font-semibold">{t(LABEL[sms.status])}</span>
        <span className="block nums text-text-muted">{formatTjPhone(sms.phone)}</span>
        {sms.status === 'FAILED' && sms.error && (
          <span className="block text-text">{sms.error}</span>
        )}
      </span>
    </div>
  );
}
