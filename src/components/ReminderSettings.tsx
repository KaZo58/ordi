import { BellRing } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NotifyError, findProblem, requestPermission, sendTest, stopReminders, updateReminders, type NotifyProblem } from '../lib/notify';
import { isNative } from '../lib/platform';
import { REMINDER_DAYS, REMINDER_HOUR } from '../lib/reminders';
import { useNotifyContext } from '../state/reminders';
import { useStore } from '../state/store';
import { useToast } from './Toast';

export function ReminderSettings() {
  const { t, settings, updateSettings } = useStore();
  const context = useNotifyContext();
  const toast = useToast();
  const { config } = context;
  const [problem, setProblem] = useState<NotifyProblem | null>(null);
  const [busy, setBusy] = useState(false);

  // Permission can be taken away in the system settings, and signing out ends browser reminders.
  useEffect(() => {
    let current = true;
    const check = () => {
      findProblem(config).then((found) => current && setProblem(found), () => {});
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      current = false;
      document.removeEventListener('visibilitychange', check);
    };
  }, [config]);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await task();
    } catch (error) {
      setProblem(error instanceof NotifyError ? error.problem : 'failed');
    } finally {
      setBusy(false);
    }
  };

  const toggle = (on: boolean) =>
    run(async () => {
      if (on) {
        await requestPermission(config);
        await updateReminders({ ...context, settings: { ...settings, reminders: true } });
      }
      updateSettings({ reminders: on });
      if (!on) await stopReminders(config);
    });

  const test = () =>
    run(async () => {
      await sendTest(context);
      toast(t('reminder.test.sent'));
    });

  // Without these, the switch could only fail; it still works for switching off.
  const impossible = problem === 'unsupported' || problem === 'noAccount';

  return (
    <section className="card" aria-labelledby="reminder-title">
      <h2 className="card-title" id="reminder-title">{t('reminder.title')}</h2>
      <label className="switch-row">
        <span>
          <span className="switch-title">{t('reminder.on')}</span>
          <span className="field-hint">{t(isNative() ? 'reminder.on.hint.app' : 'reminder.on.hint.web', { hour: REMINDER_HOUR })}</span>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={settings.reminders}
          disabled={busy || (impossible && !settings.reminders)}
          onChange={(event) => void toggle(event.target.checked)}
        />
      </label>
      {busy && <p className="field-hint reminder-problem" role="status">{t('reminder.busy')}</p>}
      {problem && <p className="field-error reminder-problem" role="alert">{t(`reminder.problem.${problem}`)}</p>}

      {settings.reminders && (
        <>
          <div className="field reminder-field">
            <label className="label" htmlFor="reminder-days">{t('reminder.days')}</label>
            <select
              id="reminder-days"
              className="input"
              value={settings.reminderDays}
              aria-describedby="reminder-days-hint"
              onChange={(event) => updateSettings({ reminderDays: Number(event.target.value) })}
            >
              {REMINDER_DAYS.map((days) => (
                <option key={days} value={days}>{t('reminder.days.option', { days })}</option>
              ))}
            </select>
            <p className="field-hint" id="reminder-days-hint">
              {t(settings.reminderDays > 7 ? 'reminder.days.hint' : 'reminder.days.hint.short')}
            </p>
          </div>
          <label className="switch-row">
            <span>
              <span className="switch-title">{t('reminder.payments')}</span>
              <span className="field-hint">{t('reminder.payments.hint')}</span>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              checked={settings.reminderPayments}
              onChange={(event) => updateSettings({ reminderPayments: event.target.checked })}
            />
          </label>
          <div className="button-row">
            <button className="btn" onClick={test} disabled={busy || problem !== null}>
              <BellRing size={18} aria-hidden="true" />
              {t('reminder.test')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
