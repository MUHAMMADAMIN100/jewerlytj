import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { initTheme } from './shared/lib/theme';
import { translate, useLanguageStore } from './shared/lib/i18n';
import { consumeUpdateNotice } from './shared/lib/app-update';
import { toast } from './shared/ui';
import { watchNetworkStatus } from './app/connection-store';
import { router } from './app/router';
import { watchForUpdates } from './app/update-watch';
import './index.css';

// Тема применяется до первой отрисовки: иначе тёмный интерфейс на мгновение
// вспыхивает белым, и в полумраке магазина это бьёт по глазам.
initTheme();
document.documentElement.lang = useLanguageStore.getState().language;

// Подписка вне React: событие о пропаже сети может прийти раньше, чем
// смонтируется первый компонент.
watchNetworkStatus();

// Новая версия на сайте — перезагрузка при следующем переходе между
// разделами, пока открытая вкладка не попросила файл, которого уже нет.
watchForUpdates(router);

// Страница только что перезагрузилась ради новой версии: экран мигнул не
// просто так — пусть кассир это знает.
if (consumeUpdateNotice()) toast.success(translate('appUpdated'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
