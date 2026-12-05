import { useEffect, useState } from 'react';
import { KeyRound, Lock, Plus, UserCog } from 'lucide-react';
import type { UserDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { useTranslation } from '@/shared/lib/i18n';
import { checkPassword } from '@/shared/lib/password';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  Dialog,
  Input,
  Select,
  Switch,
  toast,
} from '@/shared/ui';
import { useAuthStore } from '@/entities/auth/model';
import { useCreateUser, useResetPin, useUpdateUser, useUsers } from '@/entities/settings/api';
import { ChangePasswordDialog } from './ChangePasswordDialog';

/**
 * Сотрудники: список, новый сотрудник, смена пароля, сброс PIN и отключение.
 *
 * Себя отключить нельзя — переключатель у своей строки не показывается.
 */
export function EmployeesCard() {
  const { t } = useTranslation();
  const currentUser = useAuthStore((state) => state.user);

  const { data: users } = useUsers();
  const createUser = useCreateUser();
  const updateUser = useUpdateUser();
  const resetPin = useResetPin();

  const [userDialogOpen, setUserDialogOpen] = useState(false);
  const [passwordUser, setPasswordUser] = useState<UserDto | null>(null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('employees')}</CardTitle>
        <Button variant="primary" size="sm" onClick={() => setUserDialogOpen(true)}>
          <Plus />
          {t('add')}
        </Button>
      </CardHeader>

      <ul className="divide-y divide-border-base">
        {(users ?? []).map((user) => (
          <UserRow
            key={user.id}
            user={user}
            isSelf={user.id === currentUser?.id}
            onChangePassword={() => setPasswordUser(user)}
            onToggleActive={async (active) => {
              try {
                await updateUser.mutateAsync({ id: user.id, input: { active } });
              } catch (error) {
                toast.error(describeError(error));
              }
            }}
            onResetPin={async () => {
              try {
                await resetPin.mutateAsync(user.id);
                toast.success(t('resetPin'));
              } catch (error) {
                toast.error(describeError(error));
              }
            }}
          />
        ))}
      </ul>

      <ChangePasswordDialog
        user={passwordUser}
        open={passwordUser !== null}
        onOpenChange={(open) => !open && setPasswordUser(null)}
      />

      <NewUserDialog
        open={userDialogOpen}
        onOpenChange={setUserDialogOpen}
        onSubmit={async (input) => {
          try {
            await createUser.mutateAsync(input);
            toast.success(t('saved'));
            setUserDialogOpen(false);
          } catch (error) {
            toast.error(describeError(error));
          }
        }}
        pending={createUser.isPending}
      />
    </Card>
  );
}

function UserRow({
  user,
  isSelf,
  onToggleActive,
  onResetPin,
  onChangePassword,
}: {
  user: UserDto;
  isSelf: boolean;
  onToggleActive: (active: boolean) => void;
  onResetPin: () => void;
  onChangePassword: () => void;
}) {
  const { t } = useTranslation();

  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3">
      <Avatar name={user.fullName} className="size-10 rounded-full text-base" />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-[15px] font-semibold text-text">
          {user.fullName}
          {isSelf && <Badge tone="brand">{t('you')}</Badge>}
        </p>
        <p className="text-xs text-text-faint">
          {user.login} · {user.role === 'OWNER' ? t('roleOwner') : t('roleCashier')}
          {user.hasPin && ' · PIN'}
        </p>
      </div>

      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          onClick={onChangePassword}
          aria-label={`${t('changePassword')}: ${user.fullName}`}
          title={t('changePassword')}
        >
          <Lock />
        </Button>

        {user.hasPin && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onResetPin}
            aria-label={`${t('resetPin')}: ${user.fullName}`}
            title={t('resetPin')}
          >
            <KeyRound />
          </Button>
        )}

        {!isSelf && (
          <Switch
            checked={user.active}
            onCheckedChange={onToggleActive}
            label={<span className="sr-only">{t('active')}</span>}
          />
        )}
      </div>
    </li>
  );
}

function NewUserDialog({
  open,
  onOpenChange,
  onSubmit,
  pending,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: {
    login: string;
    fullName: string;
    password: string;
    role: 'OWNER' | 'CASHIER';
  }) => void;
  pending: boolean;
}) {
  const { t } = useTranslation();
  const [login, setLogin] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'OWNER' | 'CASHIER'>('CASHIER');

  useEffect(() => {
    if (open) {
      setLogin('');
      setFullName('');
      setPassword('');
      setRole('CASHIER');
    }
  }, [open]);

  // Те же требования к паролю, что и при его смене: пароль нового
  // сотрудника живёт до первой смены, а она может не наступить.
  const passwordProblem = checkPassword(password, login);
  const passwordError =
    password.length === 0
      ? undefined
      : passwordProblem === 'short'
        ? t('passwordTooShort')
        : passwordProblem === 'simple'
          ? t('passwordTooSimple')
          : undefined;
  const valid =
    /^[a-zA-Z0-9._-]{3,32}$/.test(login.trim()) &&
    fullName.trim().length >= 2 &&
    passwordProblem === null;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('newEmployee')}
      size="sm"
      footer={
        <Button
          variant="primary"
          size="lg"
          block
          disabled={!valid}
          loading={pending}
          onClick={() =>
            onSubmit({ login: login.trim(), fullName: fullName.trim(), password, role })
          }
        >
          {t('save')}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Input
          label={t('fullName')}
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          leading={<UserCog />}
          autoFocus
        />

        <Input
          label={t('loginField')}
          value={login}
          onChange={(event) => setLogin(event.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          hint={t('loginHint')}
        />

        <Input
          label={t('password')}
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="new-password"
          error={passwordError}
          hint={passwordError ? undefined : t('passwordTooShort')}
        />

        <Select
          label={t('role')}
          value={role}
          onValueChange={(value) => setRole(value as 'OWNER' | 'CASHIER')}
          options={[
            { value: 'CASHIER', label: t('roleCashier') },
            { value: 'OWNER', label: t('roleOwner') },
          ]}
        />
      </div>
    </Dialog>
  );
}
