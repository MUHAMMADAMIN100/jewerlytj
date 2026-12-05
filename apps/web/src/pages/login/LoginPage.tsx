import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Languages, Lock, Moon, Sun, User } from 'lucide-react';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { useThemeStore } from '@/shared/lib/theme';
import { BrandLogo, Button, Input, Keypad } from '@/shared/ui';
import { useAuthStore } from '@/entities/auth/model';

/** Точки, показывающие, сколько цифр PIN уже введено. */
function PinDots({ length, error }: { length: number; error: boolean }) {
  return (
    <div className={cn('flex justify-center gap-3', error && 'animate-flash')}>
      {[0, 1, 2, 3].map((index) => (
        <span
          key={index}
          className={cn(
            'size-4 rounded-full transition-all duration-150',
            error
              ? 'bg-danger'
              : index < length
                ? 'scale-110 bg-brand-gradient shadow-glow-brand'
                : 'bg-border-strong',
          )}
        />
      ))}
    </div>
  );
}

export default function LoginPage() {
  const { t, language, setLanguage } = useTranslation();
  const theme = useThemeStore((state) => state.theme);
  const toggleTheme = useThemeStore((state) => state.toggle);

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
      {/* Лучи солнца из логотипа расходятся от нижнего края: первый экран
          встречает брендом бутика, а не пустой формой. */}
      <div aria-hidden className="sunburst pointer-events-none absolute inset-0" />

      <header className="relative flex items-center justify-end gap-3 p-4 pt-safe">
        <button
          type="button"
          onClick={() => setLanguage(language === 'ru' ? 'tj' : 'ru')}
          className={cn(
            'flex h-11 cursor-pointer items-center gap-2 rounded-xl px-3',
            'text-sm font-semibold text-text-muted transition-colors hover:bg-bg-subtle hover:text-text',
          )}
        >
          <Languages className="size-4" />
          {language === 'ru' ? 'Тоҷикӣ' : 'Русский'}
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? t('themeLight') : t('themeDark')}
          className={cn(
            'flex size-11 cursor-pointer items-center justify-center rounded-full',
            'text-text-muted transition-colors hover:bg-bg-subtle hover:text-text',
          )}
        >
          {theme === 'dark' ? <Sun className="size-5" /> : <Moon className="size-5" />}
        </button>
      </header>

      <main className="relative flex flex-1 items-center justify-center px-4 pb-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex flex-col items-center gap-4 text-center">
            <BrandLogo className="w-44 drop-shadow-[0_18px_40px_rgb(0_0_0/0.35)]" />
            <div>
              {/* Название для программ чтения с экрана: на логотипе оно уже
                  нарисовано, второй раз крупно писать его незачем. */}
              <h1 className="sr-only">{t('appName')}</h1>
              <p className="font-display text-2xl font-semibold tracking-[-0.01em] text-text">
                {lockedToPin ? user.fullName : t('login')}
              </p>
            </div>
          </div>

          {lockedToPin ? (
            <div className="flex flex-col gap-6 border-beam rounded-3xl border border-border-base/70 bg-surface p-5 shadow-raised">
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
              className="flex flex-col gap-4 border-beam rounded-3xl border border-border-base/70 bg-surface p-5 shadow-raised"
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
