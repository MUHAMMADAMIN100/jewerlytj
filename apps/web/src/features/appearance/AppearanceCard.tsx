import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Dialog,
  Keypad,
  SegmentedControl,
  toast,
} from '@/shared/ui';
import { useAuthStore } from '@/entities/auth/model';
import { useSetOwnPin } from '@/entities/settings/api';

/**
 * Личное оформление: язык и свой PIN. Тема у кассы одна — светлая.
 *
 * Это единственное, что в настройках доступно кассиру. Страница настроек
 * целиком для него закрыта, поэтому карточка показывается ещё и на экране
 * смены — иначе кассиру негде было бы задать PIN для быстрого входа.
 */
export function AppearanceCard() {
  const { t, language, setLanguage } = useTranslation();

  const hasPin = useAuthStore((state) => state.user?.hasPin ?? false);
  const refreshProfile = useAuthStore((state) => state.refreshProfile);
  const setOwnPin = useSetOwnPin();

  const [pinDialogOpen, setPinDialogOpen] = useState(false);
  const [newPin, setNewPin] = useState('');

  async function handleSetPin() {
    try {
      await setOwnPin.mutateAsync(newPin);
      await refreshProfile();
      toast.success(t('pinSaved'));
      setPinDialogOpen(false);
      setNewPin('');
    } catch (error) {
      toast.error(describeError(error));
      setNewPin('');
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('theme')}</CardTitle>
      </CardHeader>
      <CardBody className="flex flex-col gap-3">
        <SegmentedControl
          value={language}
          onChange={setLanguage}
          options={[
            { value: 'ru', label: 'Русский' },
            { value: 'tj', label: 'Тоҷикӣ' },
          ]}
        />

        <Button variant="secondary" size="lg" block onClick={() => setPinDialogOpen(true)}>
          <KeyRound />
          {hasPin ? t('changePin') : t('setPin')}
        </Button>
      </CardBody>

      {/* PIN задаётся своей клавиатурой: четыре цифры набираются быстрее
          крупными кнопками, чем системной клавиатурой телефона. */}
      <Dialog
        open={pinDialogOpen}
        onOpenChange={(open) => {
          setPinDialogOpen(open);
          if (!open) setNewPin('');
        }}
        title={hasPin ? t('changePin') : t('setPin')}
        description={t('pinHint')}
        size="sm"
        footer={
          <Button
            variant="primary"
            size="lg"
            block
            disabled={newPin.length !== 4}
            loading={setOwnPin.isPending}
            onClick={() => void handleSetPin()}
          >
            {t('save')}
          </Button>
        }
      >
        <div className="flex flex-col gap-5">
          <div className="flex justify-center gap-3">
            {[0, 1, 2, 3].map((index) => (
              <span
                key={index}
                className={cn(
                  'size-4 rotate-45 rounded-[3px] transition-all duration-300 ease-[var(--ease-spring)]',
                  index < newPin.length
                    ? 'scale-110 bg-brand-gradient shadow-glow-brand'
                    : 'border border-border-strong bg-surface',
                )}
              />
            ))}
          </div>

          <Keypad
            onDigit={(digit) =>
              setNewPin((current) => (current.length < 4 ? current + digit : current))
            }
            onBackspace={() => setNewPin((current) => current.slice(0, -1))}
            onClear={() => setNewPin('')}
          />
        </div>
      </Dialog>
    </Card>
  );
}
