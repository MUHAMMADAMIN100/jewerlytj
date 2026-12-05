import type { PaymentDto } from '@chrono/shared';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { BankLogo } from './bank-logo';
import { paymentLabel } from './payment-label';

/**
 * Способ оплаты с логотипом банка: «Безналичный · [логотип] Alif».
 *
 * Текст остаётся целиком — «Безналичный · Alif» — и читается так же, как
 * печатается на чеке; логотип стоит между ними как картинка без подписи.
 * На печать логотип не идёт (no-print): чековый принтер картинки мажет.
 */
export function PaymentLabel({
  payment,
  className,
  logoClassName,
}: {
  payment: Pick<PaymentDto, 'method' | 'channelName'>;
  className?: string;
  logoClassName?: string;
}) {
  const { t } = useTranslation();
  if (payment.method !== 'CASHLESS' || !payment.channelName) {
    return <span className={className}>{paymentLabel(payment, t)}</span>;
  }
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)}>
      <span className="shrink-0">{t('cashless')} · </span>
      <BankLogo name={payment.channelName} className={cn('no-print size-5', logoClassName)} />
      <span className="truncate">{payment.channelName}</span>
    </span>
  );
}
