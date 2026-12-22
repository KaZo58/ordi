import { Dices, KeyRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { MIN_PASSWORD_LENGTH, generatePassword } from '../../shared/password.js';
import { SyncError, changePassword, type SyncConfig, type SyncErrorKind } from '../lib/sync';
import { useStore } from '../state/store';
import { useToast } from './Toast';

export function ChangePassword({ config }: { config: SyncConfig }) {
  const { t } = useStore();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  /** A generated password is shown, because nobody has seen it yet. */
  const [visible, setVisible] = useState(false);
  const [others, setOthers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SyncErrorKind | null>(null);

  const close = () => {
    setOpen(false);
    setCurrent('');
    setNext('');
    setVisible(false);
    setOthers(false);
    setError(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (next.trim().length < MIN_PASSWORD_LENGTH) {
      setError('weakPassword');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await changePassword(config, current, next, others);
      toast(t('password.changed'));
      close();
    } catch (err) {
      setError(err instanceof SyncError ? err.kind : 'unreachable');
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button className="btn" onClick={() => setOpen(true)}>
        <KeyRound size={18} aria-hidden="true" />
        {t('password.change')}
      </button>
    );
  }

  return (
    <form className="sync-form panel" onSubmit={submit} noValidate>
      <h3 className="panel-title">{t('password.change')}</h3>
      {/* Tells password managers which account this is. */}
      <input type="text" autoComplete="username" value={config.account?.name ?? ''} readOnly hidden />
      <div className="field">
        <label className="label" htmlFor="password-current">{t('password.current')}</label>
        <input
          id="password-current"
          className="input"
          type="password"
          autoComplete="current-password"
          value={current}
          aria-invalid={error === 'wrongPassword' ? true : undefined}
          onChange={(event) => setCurrent(event.target.value)}
        />
      </div>
      <div className="field">
        <label className="label" htmlFor="password-next">{t('password.next')}</label>
        <div className="input-with-button">
          <input
            id="password-next"
            className="input"
            type={visible ? 'text' : 'password'}
            autoComplete="new-password"
            autoCapitalize="off"
            spellCheck={false}
            value={next}
            aria-describedby="password-next-hint"
            aria-invalid={error === 'weakPassword' ? true : undefined}
            onChange={(event) => setNext(event.target.value)}
          />
          <button
            type="button"
            className="btn"
            onClick={() => {
              setNext(generatePassword());
              setVisible(true);
            }}
          >
            <Dices size={18} aria-hidden="true" />
            {t('password.generate')}
          </button>
        </div>
        <p className="field-hint" id="password-next-hint">{t('password.next.hint', { count: MIN_PASSWORD_LENGTH })}</p>
      </div>
      <label className="switch-row">
        <span>
          <span className="switch-title">{t('password.others')}</span>
          <span className="field-hint">{t('password.others.hint')}</span>
        </span>
        <input type="checkbox" className="switch" role="switch" checked={others} onChange={(event) => setOthers(event.target.checked)} />
      </label>
      {error && <p className="field-error" role="alert">{t(`sync.error.${error}`)}</p>}
      <div className="button-row">
        <button type="submit" className="btn btn-primary" disabled={busy || !current || !next}>{t('common.save')}</button>
        <button type="button" className="btn" onClick={close}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}
