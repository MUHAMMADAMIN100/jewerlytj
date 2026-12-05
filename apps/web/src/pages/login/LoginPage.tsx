import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Languages, Lock, User } from 'lucide-react';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { BrandLogo, Button, Input, Keypad } from '@/shared/ui';
import { useAuthStore } from '@/entities/auth/model';

/**
 * Сколько цифр PIN уже введено: четыре ромбика огранки, набранные
 * наполняются золотом. Неверный PIN — ромбики краснеют и качаются.
 */
function PinDots({ length, error }: { length: number; error: boolean }) {
  return (
    <div className={cn('flex justify-center gap-4 py-1', error && 'animate-shake')}>
      {[0, 1, 2, 3].map((index) => (
        <span
          key={index}
          className={cn(
            'size-3.5 rotate-45 rounded-[3px] transition-all duration-300 ease-[var(--ease-spring)]',
            error
              ? 'bg-danger'
              : index < length
                ? 'scale-125 bg-brand-gradient shadow-glow-brand'
                : 'border border-border-strong bg-surface',
          )}
        />
      ))}
    </div>
  );
}

export default function LoginPage() {
  const { t, language, setLanguage } = useTranslation();

  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const login = useAuthStore((state) => state.login);
  const loginWithPin = useAuthStore((state) => state.loginWithPin);
  const logout = useAuthStore((state) => state.logout);

  const [loginValue, setLoginValue] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const lockedToPin = status === 'locked' && user?.hasPin;

  /**
   * PIN отправляется сам, как только набраны четыре цифры.
   *
   * Отдельная кнопка «войти» здесь лишняя: длина PIN фиксирована, и
   * дополнительное нажатие только замедляет вход в начале смены.
   */
  useEffect(() => {
    if (pin.length !== 4 || !user) return;

    let cancelled = false;
    setPending(true);
    setError(null);

    loginWithPin(user.id, pin)
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(describeError(cause));
        setPin('');
      })
      .finally(() => {
        if (!cancelled) setPending(false);
      });

    return () => {
      cancelled = true;
    };
  }, [pin, user, loginWithPin]);

  if (status === 'authenticated') return <Navigate to="/" replace />;

  async function handlePasswordSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setPending(true);

    try {
      await login(loginValue.trim(), password);
    } catch (cause) {
      setError(describeError(cause));
      setPassword('');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-bg">
      {/* Грани большого бриллианта тонкими линиями за формой: первый экран
          встречает витриной бутика, а не пустой формой. */}
      <div aria-hidden className="facets pointer-events-none absolute inset-0 animate-in-fade" />

      <header className="relative flex items-center justify-end gap-3 p-4 pt-safe">
        <button
          type="button"
          onClick={() => setLanguage(language === 'ru' ? 'tj' : 'ru')}
          className={cn(
            'flex h-11 cursor-pointer items-center gap-2 rounded-full border border-border-base bg-surface/80 px-4',
            'text-sm font-semibold text-text-muted shadow-card transition-colors hover:border-border-strong hover:text-text',
          )}
        >
          <Languages className="size-4" />
          {language === 'ru' ? 'Тоҷикӣ' : 'Русский'}
        </button>
      </header>

      <main className="relative flex flex-1 items-center justify-center px-4 pb-10">
        <div className="w-full max-w-sm">
          <div className="relative isolate mb-7 flex flex-col items-center gap-5 text-center">
            {/* Под знаком и заголовком грани фона гаснут в цвет слоновой
                кости: линии не перечёркивают надпись JEWELRY.TJ. */}
            <div
              aria-hidden
              className="pointer-events-none absolute -inset-x-16 -inset-y-10 -z-10 bg-[radial-gradient(closest-side,var(--bg)_62%,transparent)]"
            />
            {/* Камень знака «гравируется» линиями при каждом открытии входа. */}
            <BrandLogo draw className="w-56" />
            <div className="animate-in-up [animation-delay:0.5s]">
              {/* Название для программ чтения с экрана: на логотипе оно уже
                  нарисовано, второй раз крупно писать его незачем. */}
              <h1 className="sr-only">{t('appName')}</h1>
              <p className="title-display text-[2rem] text-text">
                {lockedToPin ? user.fullName : t('login')}
              </p>
            </div>
          </div>

          {lockedToPin ? (
            <div className="flex flex-col gap-6 rounded-[1.75rem] border border-border-base bg-surface p-5 shadow-float animate-dialog-in [animation-delay:0.25s]">
              <PinDots length={pin.length} error={Boolean(error)} />

              {error && (
                <p role="alert" className="text-center text-sm font-semibold text-danger">
                  {error}
                </p>
              )}

              <Keypad
                onDigit={(digit) => {
                  if (pending) return;
                  setError(null);
                  setPin((current) => (current.length < 4 ? current + digit : current));
                }}
                onBackspace={() => setPin((current) => current.slice(0, -1))}
                onClear={() => setPin('')}
              />

              <Button
                variant="ghost"
                block
                onClick={() => {
                  void logout({ forgetUser: true });
                  setPin('');
                  setError(null);
                }}
              >
                {t('useAnotherAccount')}
              </Button>
            </div>
          ) : (
            <form
              onSubmit={handlePasswordSubmit}
              className="flex flex-col gap-4 rounded-[1.75rem] border border-border-base bg-surface p-6 shadow-float animate-dialog-in [animation-delay:0.25s]"
            >
              <Input
                label={t('loginField')}
                value={loginValue}
                onChange={(event) => setLoginValue(event.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                leading={<User />}
                required
              />

              <Input
                label={t('password')}
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                leading={<Lock />}
                error={error ?? undefined}
                required
              />

              <Button type="submit" variant="primary" size="lg" block loading={pending}>
                {t('signIn')}
              </Button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
