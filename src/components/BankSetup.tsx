import { ExternalLink, FileKey } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { callbackUrl, setUpBank } from '../lib/bank';
import { SyncError, type SyncConfig, type SyncErrorKind } from '../lib/sync';
import { useStore } from '../state/store';
import { CopyLine } from './CopyLine';

const MAX_KEY_BYTES = 8 * 1024;
const STEPS = 3;
/** What Enable Banking asks for. The form there is in English. */
const PROJECT = 'https://github.com/KaZo58/ordi';
const DESCRIPTION = 'Private, self-hosted app to view my own bank accounts';

/** For the administrator: gives the server access to Enable Banking. */
export function BankSetup({ config, onDone }: { config: SyncConfig; onDone: () => Promise<void> }) {
  const { t } = useStore();
  const [appId, setAppId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SyncErrorKind | null>(null);

  const chooseFile = (chosen: File | null) => {
    setFile(chosen);
    // Enable Banking names the key file after the application.
    const id = /^([\da-f]{8}-[\da-f-]{27})\b.*\.pem$/i.exec(chosen?.name ?? '')?.[1];
    if (id && !appId.trim()) setAppId(id);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      if (file.size > MAX_KEY_BYTES) throw new SyncError('bankKey');
      await setUpBank(config, appId, await file.text());
      await onDone();
    } catch (err) {
      setError(err instanceof SyncError ? err.kind : 'server');
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="bank-setup-title">
      <h2 className="card-title" id="bank-setup-title">{t('bank.setup.title')}</h2>
      <p>{t('bank.setup.text')}</p>
      <h3 className="setup-step" aria-live="polite">{t('bank.setup.step', { step, count: STEPS })}: {t(`bank.setup.step${step as 1 | 2 | 3}`)}</h3>
      {step === 1 && (
        <>
          <ol className="steps">
            <li>
              {t('bank.setup.open')}{' '}
              <a className="link" href="https://enablebanking.com/cp/applications" target="_blank" rel="noreferrer noopener">
                enablebanking.com
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            </li>
            <li>{t('bank.setup.choose')}</li>
            <li>{t('bank.setup.fill')}</li>
          </ol>
          <div className="copy-lines">
            <CopyLine label="Application name" value="Ordi" />
            <CopyLine label="Allowed redirect URLs" value={callbackUrl(config)} />
            <CopyLine label="Application description" value={DESCRIPTION} />
            <CopyLine label="Privacy URL" value={PROJECT} />
            <CopyLine label="Terms URL" value={`${PROJECT}/blob/main/LICENSE`} />
          </div>
          <p className="field-hint">{t('bank.setup.email')}</p>
          <p>{t('bank.setup.register')}</p>
        </>
      )}
      {step === 2 && (
        <>
          <ol className="steps">
            <li>{t('bank.setup.activate')}</li>
            <li>{t('bank.setup.link')}</li>
          </ol>
          <p className="field-hint">{t('bank.setup.twice')}</p>
        </>
      )}
      {step === 3 && <form className="sync-form" onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor="bank-key">{t('bank.setup.key')}</label>
          <input
            id="bank-key"
            className="input input-file"
            type="file"
            accept=".pem,.key,application/x-pem-file"
            aria-describedby="bank-key-hint"
            onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
          />
          <p className="field-hint" id="bank-key-hint">{t('bank.setup.key.hint')}</p>
        </div>
        <div className="field">
          <label className="label" htmlFor="bank-app">{t('bank.setup.appId')}</label>
          <input
            id="bank-app"
            className="input"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            value={appId}
            onChange={(event) => setAppId(event.target.value)}
          />
        </div>
        {error && <p className="field-error" role="alert">{t(`sync.error.${error}`)}</p>}
        <div className="button-row">
          <button type="button" className="btn" disabled={busy} onClick={() => setStep(2)}>{t('common.back')}</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !file || !appId.trim()}>
            <FileKey size={18} aria-hidden="true" />
            {t(busy ? 'bank.setup.busy' : 'bank.setup.save')}
          </button>
        </div>
      </form>}
      {step < STEPS && (
        <div className="button-row">
          {step > 1 && <button className="btn" onClick={() => setStep(step - 1)}>{t('common.back')}</button>}
          <button className="btn btn-primary" onClick={() => setStep(step + 1)}>{t('common.next')}</button>
        </div>
      )}
    </section>
  );
}
