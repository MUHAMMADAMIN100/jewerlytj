import { AlertTriangle, RefreshCw, WifiOff } from 'lucide-react';
import { useEffect } from 'react';
import { useRouteError } from 'react-router-dom';
import { cn } from '@/shared/lib/cn';
import { isChunkLoadError } from '@/shared/lib/app-update';
import { useTranslation } from '@/shared/lib/i18n';
import { Button, Card, EmptyState } from '@/shared/ui';

/**
 * Экран непредвиденной ошибки — вместо английской страницы React Router
 * «для разработчика».
 *
 * Техническая причина кассиру ни к чему: она уходит в консоль. Кнопки две —
 * обновить страницу и начисто открыть кассу. Если не загрузился файл
 * раздела, новой версии на сайте нет (это уже проверил lazyWithReload):
 * значит, пропала связь — так и говорим.
 */
export function RouteError({ fullScreen = false }: { fullScreen?: boolean }) {
  const error = useRouteError();
  const { t } = useTranslation();
  const loadFailed = isChunkLoadError(error);

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div
      role="alert"
      className={cn(
        'flex items-center justify-center p-5',
        fullScreen ? 'min-h-dvh bg-bg' : 'min-h-[70dvh]',
      )}
    >
      <Card className="w-full max-w-md">
        <EmptyState
          icon={loadFailed ? <WifiOff /> : <AlertTriangle />}
          title={t(loadFailed ? 'loadFailedTitle' : 'errorTitle')}
          hint={t(loadFailed ? 'loadFailedHint' : 'errorHint')}
          action={
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
                <RefreshCw />
                {t('reloadPage')}
              </Button>
              {/* Полная загрузка, а не переход внутри приложения: сломанное
                  состояние не должно доехать до кассы. */}
              <Button variant="secondary" size="lg" onClick={() => window.location.assign('/')}>
                {t('toPos')}
              </Button>
            </div>
          }
        />
      </Card>
    </div>
  );
}
