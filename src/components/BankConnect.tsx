import { ChevronRight, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { BANK_COUNTRIES, connectBank, fetchBanks, findBanks } from '../lib/bank';
import { SyncError, type SyncConfig, type SyncErrorKind } from '../lib/sync';
import { useStore } from '../state/store';

/** The country of the device, if it has supported banks. */
function likelyCountry(): string {
  const region = /-([A-Z]{2})$/.exec(navigator.language)?.[1] ?? '';
  return BANK_COUNTRIES.includes(region) ? region : 'DE';
}

export function BankConnect({ config }: { config: SyncConfig }) {
  const { t, settings } = useStore();
  const [country, setCountry] = useState(likelyCountry);
  const [banks, setBanks] = useState<string[] | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SyncErrorKind | null>(null);

  const countries = useMemo(() => {
    const names = new Intl.DisplayNames([settings.language], { type: 'region' });
    return BANK_COUNTRIES.map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name));
  }, [settings.language]);

  const { url, token } = config;
  useEffect(() => {
    let current = true;
    setBanks(null);
    setError(null);
    fetchBanks({ url, token }, country).then(
      (list) => current && setBanks(list),
      (err: unknown) => current && setError(err instanceof SyncError ? err.kind : 'server'),
    );
    return () => {
      current = false;
    };
  }, [url, token, country]);

  const matches = useMemo(() => findBanks(banks ?? [], query), [banks, query]);

  const connect = async (bank: string) => {
    setBusy(true);
    setError(null);
    try {
      // On Android, other websites open in the browser, where the app of the bank can take over.
      window.location.assign(await connectBank(config, bank, country, settings.language));
    } catch (err) {
      setError(err instanceof SyncError ? err.kind : 'server');
    }
    setBusy(false);
  };

  return (
    <section className="card" aria-labelledby="bank-connect-title">
      <h2 className="card-title" id="bank-connect-title">{t('bank.connect.title')}</h2>
      <p>{t('bank.connect.text')}</p>
      <div className="sync-form">
        <div className="field">
          <label className="label" htmlFor="bank-country">{t('bank.connect.country')}</label>
          <select id="bank-country" className="input" value={country} onChange={(event) => setCountry(event.target.value)}>
            {countries.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="bank-name">{t('bank.connect.bank')}</label>
          <div className="search">
            <Search size={18} aria-hidden="true" />
            <input
              id="bank-name"
              type="search"
              autoComplete="off"
              value={query}
              placeholder={t('bank.connect.placeholder')}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>
      </div>
      <div aria-live="polite">
        {!banks && !error && <p className="field-hint">{t('bank.connect.loading')}</p>}
        {banks && query.trim() && matches.length === 0 && <p className="field-hint">{t('bank.connect.none')}</p>}
        {busy && <p className="field-hint">{t('bank.connect.busy')}</p>}
      </div>
      {error && <p className="field-error" role="alert">{t(`sync.error.${error}`)}</p>}
      {matches.length > 0 && (
        <ul className="bank-choices">
          {matches.map((bank) => (
            <li key={bank}>
              <button className="bank-choice" disabled={busy} onClick={() => void connect(bank)}>
                <span>{bank}</span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
