import { useEffect } from 'react';
import { EntryEditor } from './components/EntryEditor';
import { LocalNotice } from './components/LocalNotice';
import { Nav } from './components/Nav';
import { ToastProvider } from './components/Toast';
import { UpdateNotice } from './components/UpdateNotice';
import { applyTheme, resolveTheme } from './lib/platform';
import { useRoute } from './lib/router';
import { BankPage } from './pages/BankPage';
import { ListPage } from './pages/ListPage';
import { OverviewPage } from './pages/OverviewPage';
import { SettingsPage } from './pages/SettingsPage';
import { useReminders } from './state/reminders';
import { useStore } from './state/store';

export function App() {
  const route = useRoute();
  const { settings } = useStore();
  useReminders();

  useEffect(() => {
    const apply = () => applyTheme(resolveTheme(settings.theme));
    apply();
    if (settings.theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [settings.theme]);

  useEffect(() => {
    document.documentElement.lang = settings.language;
  }, [settings.language]);

  // Start each page at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route.page]);

  const editorKey = route.editor
    ? route.editor.mode === 'new'
      ? `new-${route.editor.category}`
      : `edit-${route.editor.id}`
    : null;

  return (
    <ToastProvider>
      <div className="shell">
        <Nav page={route.page} />
        <main className="main">
          {route.page !== 'settings' && <LocalNotice />}
          {route.page === 'overview' && <UpdateNotice />}
          {route.page === 'overview' && <OverviewPage />}
          {route.page === 'bank' && <BankPage />}
          {route.page === 'settings' && <SettingsPage />}
          {route.page !== 'overview' && route.page !== 'bank' && route.page !== 'settings' && (
            <ListPage key={route.page} category={route.page} />
          )}
        </main>
      </div>
      {route.editor && editorKey && <EntryEditor key={editorKey} page={route.page} editor={route.editor} />}
    </ToastProvider>
  );
}
