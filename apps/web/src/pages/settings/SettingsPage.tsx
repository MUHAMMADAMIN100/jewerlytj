import {
  ChevronLeft,
  ChevronRight,
  CreditCard,
  MessageSquareText,
  Palette,
  ReceiptText,
  Store,
  Users,
} from 'lucide-react';
import { Link, Navigate, NavLink, useParams } from 'react-router-dom';
import { cn } from '@/shared/lib/cn';
import { useTranslation, type TranslationKey } from '@/shared/lib/i18n';
import { useMediaQuery } from '@/shared/lib/use-media-query';
import { AppearanceCard } from '@/features/appearance/AppearanceCard';
import { EmployeesCard } from './EmployeesCard';
import { PaymentChannelsCard } from './PaymentChannelsCard';
import { SmsSettingsCard } from './SmsSettingsCard';
import { StoreSettingsCard } from './StoreSettingsCard';

/**
 * Разделы настроек.
 *
 * Раньше всё лежало одной длинной страницей, и до сотрудников приходилось
 * долистывать мимо формы магазина. Теперь у каждого раздела свой адрес:
 * работают кнопка «назад» браузера и прямые ссылки.
 */
const SECTIONS = [
  { id: 'appearance', icon: Palette, title: 'theme', hint: 'settingsAppearanceHint' },
  { id: 'store', icon: Store, title: 'store', hint: 'settingsStoreHint' },
  { id: 'receipt', icon: ReceiptText, title: 'settingsReceipt', hint: 'settingsReceiptHint' },
  { id: 'payments', icon: CreditCard, title: 'paymentChannels', hint: 'settingsPaymentsHint' },
  { id: 'sms', icon: MessageSquareText, title: 'settingsSms', hint: 'settingsSmsHint' },
  { id: 'employees', icon: Users, title: 'employees', hint: 'settingsEmployeesHint' },
] as const satisfies ReadonlyArray<{
  id: string;
  icon: typeof Store;
  title: TranslationKey;
  hint: TranslationKey;
}>;

type SectionId = (typeof SECTIONS)[number]['id'];

function SectionContent({ id }: { id: SectionId }) {
  switch (id) {
    case 'appearance':
      return <AppearanceCard />;
    case 'store':
      return <StoreSettingsCard part="store" />;
    case 'receipt':
      return <StoreSettingsCard part="receipt" />;
    case 'payments':
      return <PaymentChannelsCard />;
    case 'sms':
      return <SmsSettingsCard />;
    case 'employees':
      return <EmployeesCard />;
  }
}

/** Пункт меню разделов: иконка, название и подсказка, что внутри. */
function SectionLink({
  section,
  compact,
}: {
  section: (typeof SECTIONS)[number];
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const Icon = section.icon;

  return (
    <NavLink
      to={`/settings/${section.id}`}
      className={({ isActive }) =>
        cn(
          'flex min-h-14 items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors',
          compact
            ? isActive
              ? 'bg-brand-soft text-brand-text'
              : 'text-text hover:bg-bg-subtle'
            : 'border border-border-base/70 bg-surface text-text shadow-card hover:border-brand/40',
        )
      }
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-text">
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">{t(section.title)}</span>
        {/* Приглушённый, но не бледный: на золотой подложке выбранного
            раздела бледный цвет давал контраст ниже 4.5. */}
        <span className="block truncate text-xs text-text-muted">{t(section.hint)}</span>
      </span>
      {!compact && <ChevronRight className="size-5 shrink-0 text-text-faint" aria-hidden />}
    </NavLink>
  );
}

export default function SettingsPage() {
  const { t } = useTranslation();
  const { section: param } = useParams();
  const wide = useMediaQuery('(min-width: 1024px)');

  const section = SECTIONS.find((entry) => entry.id === param);

  // Неизвестный раздел — обратно к списку.
  if (param && !section) return <Navigate to="/settings" replace />;
  // На компьютере раздел открыт всегда: пустая правая колонка смотрелась бы
  // сломанной.
  if (!section && wide) return <Navigate to="/settings/appearance" replace />;

  const title = (
    <h1 className="font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.01em] text-text">
      {t('settings')}
    </h1>
  );

  if (wide && section) {
    return (
      <div className="mx-auto w-full max-w-5xl p-6 pb-24">
        <div className="mb-4">{title}</div>
        <div className="grid grid-cols-[16rem_minmax(0,1fr)] items-start gap-6">
          <nav
            aria-label={t('settings')}
            className="sticky top-[calc(1.5rem+env(safe-area-inset-top,0px))] flex flex-col gap-1"
          >
            {SECTIONS.map((entry) => (
              <SectionLink key={entry.id} section={entry} compact />
            ))}
          </nav>
          <SectionContent id={section.id} />
        </div>
      </div>
    );
  }

  // Телефон: сначала список разделов, по нажатию — раздел с кнопкой «Назад».
  return (
    <div className="mx-auto w-full max-w-2xl p-4 pb-24">
      {section ? (
        <>
          {/* Заголовок страницы — для программ чтения экрана: на экране его
              роль играют ссылка «Настройки» и заголовок карточки раздела. */}
          <h1 className="sr-only">{t('settings')}</h1>
          <Link
            to="/settings"
            className="mb-3 inline-flex h-11 items-center gap-1 rounded-xl pr-3 text-sm font-semibold text-brand-text hover:bg-bg-subtle"
          >
            <ChevronLeft className="size-5" aria-hidden />
            {t('settings')}
          </Link>
          <SectionContent id={section.id} />
        </>
      ) : (
        <>
          <div className="mb-4">{title}</div>
          <nav aria-label={t('settings')} className="flex flex-col gap-3">
            {SECTIONS.map((entry) => (
              <SectionLink key={entry.id} section={entry} />
            ))}
          </nav>
        </>
      )}
    </div>
  );
}
