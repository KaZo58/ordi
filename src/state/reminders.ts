import { useEffect, useMemo } from 'react';
import { onReminderTap, stopReminders, updateReminders, type NotifyContext } from '../lib/notify';
import { isNative } from '../lib/platform';
import { openEdit } from '../lib/router';
import { useStore } from './store';
import { useSync } from './sync';

const DELAY_MS = 1000;

export function useNotifyContext(): NotifyContext {
  const { entries, settings, today, t, fmt, profileList, profileName } = useStore();
  const { config } = useSync();
  return useMemo(
    () => ({ entries, settings, today, t, fmt, config, profileOf: (entry) => (profileList.length > 1 ? profileName(entry) : undefined) }),
    [entries, settings, today, t, fmt, config, profileList, profileName],
  );
}

/** Keeps the reminders of this device up to date. Used once, in App. */
export function useReminders(): void {
  const context = useNotifyContext();
  const { settings, config } = context;
  const { reminders, reminderDays, reminderPayments, language, currency } = settings;

  // The phone plans everything itself. A server already knows the entries and only needs the choices.
  const choices = [reminderDays, reminderPayments, language, currency, config?.url, config?.token].join('|');
  const trigger = isNative() ? context : choices;
  useEffect(() => {
    if (!reminders) return;
    const timer = window.setTimeout(() => {
      const task = isNative() || context.config ? updateReminders(context) : stopReminders(null);
      task.catch(() => {
        // Offline, for example: this runs again at the next start.
      });
    }, DELAY_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reminders, trigger]);

  useEffect(() => onReminderTap((id) => openEdit('overview', id)), []);
}
