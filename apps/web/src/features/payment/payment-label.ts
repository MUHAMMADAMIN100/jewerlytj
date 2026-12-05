import type { PaymentDto } from '@chrono/shared';
import type { TranslationKey } from '@/shared/lib/i18n';

/**
 * Подпись способа оплаты: «Наличные», «Безналичный · Alif», «В долг».
 * Одна на чек, историю продаж и долги, чтобы способ везде назывался одинаково.
 */
export function paymentLabel(
  payment: Pick<PaymentDto, 'method' | 'channelName'>,
  t: (key: TranslationKey) => string,
): string {
  if (payment.method === 'CASH') return t('cash');
  if (payment.method === 'DEBT') return t('toDebt');
  return `${t('cashless')}${payment.channelName ? ` · ${payment.channelName}` : ''}`;
}
