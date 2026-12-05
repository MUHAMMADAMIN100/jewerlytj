import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import type { UserDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { checkPassword } from '@/shared/lib/password';
import { Button, Dialog, Input, toast } from '@/shared/ui';
import { useUpdateUser } from '@/entities/settings/api';

/**
 * Смена пароля сотрудника.
 *
 * Нужна в первую очередь самому владельцу: учётная запись, созданная при
 * развёртывании, получает пароль из переменной окружения, и он остаётся
 * записанным в настройках хостинга, пока его не сменили.
 */
export function ChangePasswordDialog({
  user,
  open,
  onOpenChange,
}: {
  user: UserDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const updateUser = useUpdateUser();

  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPassword('');
    setRepeat('');
    setTouched(false);
  }, [open]);

  if (!user) return null;

  const problem = checkPassword(password, user.login);
  const mismatch = repeat.length > 0 && password !== repeat;
  const canSubmit = problem === null && password === repeat && repeat.length > 0;

  const passwordError =
    !touched || password.length === 0
      ? undefined
      : problem === 'short'
        ? t('passwordTooShort')
        : problem === 'simple'
          ? t('passwordTooSimple')
          : undefined;

  async function handleSubmit() {
    if (!user || !canSubmit) return;

    try {
      await updateUser.mutateAsync({ id: user.id, input: { password } });
      toast.success(t('passwordChanged'));
      onOpenChange(false);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('changePassword')}
      description={user.fullName}
      size="sm"
      footer={
        <Button
          variant="primary"
          size="lg"
          block
          disabled={!canSubmit}
          loading={updateUser.isPending}
          onClick={() => void handleSubmit()}
        >
          {t('save')}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Input
          label={t('newPassword')}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setTouched(true);
          }}
          leading={<Lock />}
          error={passwordError}
          hint={passwordError ? undefined : t('passwordTooShort')}
          autoFocus
        />

        <Input
          label={t('repeatPassword')}
          type="password"
          autoComplete="new-password"
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
          leading={<Lock />}
          error={mismatch ? t('passwordsDoNotMatch') : undefined}
        />

        <p className={cn('rounded-xl bg-bg-subtle px-3 py-2 text-sm text-text-muted')}>
          {t('passwordChangeHint')}
        </p>
      </div>
    </Dialog>
  );
}
