import { Contrast, Download, ExternalLink, Landmark, Monitor, Moon, Sun, Trash2, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import { AppMark } from '../components/AppMark';
import { ProfileSettings } from '../components/ProfileSettings';
import { ReminderSettings } from '../components/ReminderSettings';
import { Segmented } from '../components/Segmented';
import { SyncSettings } from '../components/SyncSettings';
import { useToast } from '../components/Toast';
import { UpdateSettings } from '../components/UpdateSettings';
import licenses from '../generated/licenses.json';
import { LANGUAGE_NAMES } from '../i18n';
import { todayISO } from '../lib/dates';
import { saveTextFile } from '../lib/platform';
import { pageHref } from '../lib/router';
import { parseBackup, serializeBackup } from '../lib/storage';
import { useStore } from '../state/store';
import { useSync } from '../state/sync';
import { CURRENCIES, LANGUAGES, type Language, type ThemeSetting } from '../types';

const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

/** Changed versions must link to their own source code here and keep "Based on Ordi by KaZo", see NOTICE. */
const SOURCE_PAGE = 'https://github.com/KaZo58/ordi';

export function SettingsPage() {
  const { entries, profiles, settings, t, updateSettings, mergeEntries, deleteAllEntries } = useStore();
  const toast = useToast();
  const sync = useSync();
  const fileInput = useRef<HTMLInputElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const exportBackup = async () => {
    try {
      const json = serializeBackup({ entries: [...entries], profiles: [...profiles], settings });
      await saveTextFile(`ordi-backup-${todayISO()}.json`, json);
      toast(t('settings.exported'));
    } catch {
      toast(t('settings.export.failed'));
    }
  };

  const importBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset so choosing the same file again triggers another change event.
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('File too large');
      const imported = parseBackup(await file.text());
      mergeEntries(imported.entries, imported.profiles);
      toast(t('settings.imported', { count: imported.entries.length }));
    } catch {
      toast(t('settings.import.failed'));
    }
  };

  const deleteAll = () => {
    deleteAllEntries();
    setConfirmDelete(false);
    toast(t('settings.deleted'));
  };

  return (
    <>
      <header className="page-head">
        <h1>{t('settings.title')}</h1>
      </header>

      <div className="settings">
        <section className="card" aria-labelledby="appearance-title">
          <h2 className="card-title" id="appearance-title">{t('settings.appearance')}</h2>

          <Segmented<ThemeSetting>
            label={t('settings.theme')}
            showLabel
            options={[
              { value: 'system', label: t('settings.theme.system'), icon: Monitor },
              { value: 'light', label: t('settings.theme.light'), icon: Sun },
              { value: 'dark', label: t('settings.theme.dark'), icon: Moon },
              { value: 'black', label: t('settings.theme.black'), icon: Contrast },
            ]}
            value={settings.theme}
            onChange={(theme) => updateSettings({ theme })}
          />
          <p className="field-hint">{t('settings.theme.black.hint')}</p>

          <div className="field-row">
            <div className="field">
              <label className="label" htmlFor="setting-language">{t('settings.language')}</label>
              <select
                id="setting-language"
                className="input"
                value={settings.language}
                onChange={(event) => updateSettings({ language: event.target.value as Language })}
              >
                {LANGUAGES.map((language) => (
                  <option key={language} value={language} lang={language}>{LANGUAGE_NAMES[language]}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="setting-currency">{t('settings.currency')}</label>
              <select
                id="setting-currency"
                className="input"
                value={settings.currency}
                aria-describedby="setting-currency-hint"
                onChange={(event) => updateSettings({ currency: event.target.value })}
              >
                {CURRENCIES.map((currency) => (
                  <option key={currency} value={currency}>{currency}</option>
                ))}
              </select>
            </div>
          </div>
          <p className="field-hint" id="setting-currency-hint">{t('settings.currency.hint')}</p>
        </section>

        <ProfileSettings />

        <ReminderSettings />

        <section className="card" aria-labelledby="data-title">
          <h2 className="card-title" id="data-title">{t('settings.data')}</h2>
          <p>{t('settings.data.text')}</p>
          <p className="muted small">{t('settings.entries', { count: entries.length })}</p>

          <div className="button-row">
            <button className="btn" onClick={exportBackup} disabled={entries.length === 0 && profiles.length === 0}>
              <Download size={18} aria-hidden="true" />
              {t('settings.export')}
            </button>
            <button className="btn" onClick={() => fileInput.current?.click()}>
              <Upload size={18} aria-hidden="true" />
              {t('settings.import')}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={importBackup}
            />
          </div>
          <p className="field-hint">{t('settings.import.hint')}</p>

          {entries.length > 0 && (
            <div className="button-row danger-zone">
              {confirmDelete ? (
                <>
                  <button className="btn btn-danger" onClick={deleteAll}>
                    <Trash2 size={18} aria-hidden="true" />
                    {t('settings.deleteAll.confirm', { count: entries.length })}
                  </button>
                  <button className="btn" onClick={() => setConfirmDelete(false)}>{t('common.cancel')}</button>
                  {sync.config && <p className="field-hint">{t('settings.deleteAll.synced')}</p>}
                </>
              ) : (
                <button className="btn btn-ghost-danger" onClick={() => setConfirmDelete(true)}>
                  <Trash2 size={18} aria-hidden="true" />
                  {t('settings.deleteAll')}
                </button>
              )}
            </div>
          )}
        </section>

        <SyncSettings />

        <section className="card" aria-labelledby="bank-card-title">
          <h2 className="card-title" id="bank-card-title">{t('nav.bank')}</h2>
          <p>{t('bank.card')}</p>
          <div className="button-row">
            <a className="btn" href={pageHref('bank')}>
              <Landmark size={18} aria-hidden="true" />
              {t('bank.open')}
            </a>
          </div>
        </section>

        <UpdateSettings />

        <section className="card" aria-labelledby="about-title">
          <h2 className="card-title" id="about-title">{t('about.title')}</h2>
          <div className="about-head">
            <AppMark size={44} />
            <div>
              <p className="about-name">{t('app.name')}</p>
              <p className="muted small">
                {t('about.version', { version: __APP_VERSION__ })} · {t('app.tagline')}
              </p>
            </div>
          </div>

          <h3 className="about-title">{t('about.license.title')}</h3>
          <p>© 2026 KaZo. {t('about.license.text')}</p>
          <p className="about-links">
            <a href={SOURCE_PAGE} target="_blank" rel="noreferrer noopener" className="link">
              {t('about.license.source')}
              <ExternalLink size={14} aria-hidden="true" />
            </a>
            <a href={`${SOURCE_PAGE}/blob/main/LICENSE`} target="_blank" rel="noreferrer noopener" className="link">
              {t('about.oss.licenseText')}
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          </p>

          <h3 className="about-title">{t('about.privacy.title')}</h3>
          <p>{t('about.privacy.text')}</p>

          <h3 className="about-title">{t('about.disclaimer.title')}</h3>
          <p>{t('about.disclaimer.text')}</p>

          <h3 className="about-title">{t('about.trademark.title')}</h3>
          <p>{t('about.trademark.text')}</p>
        </section>

        <section className="card" aria-labelledby="oss-title">
          <h2 className="card-title" id="oss-title">{t('about.oss.title')}</h2>
          <p>{t('about.oss.text')}</p>
          <ul className="licenses">
            {licenses.packages.map((pkg) => (
              <li key={pkg.name}>
                <details>
                  <summary>
                    <span className="license-name">{pkg.name}</span>
                    <span className="muted small">{pkg.version}</span>
                    <span className="badge">{pkg.license}</span>
                  </summary>
                  {pkg.repository && (
                    <p>
                      <a href={pkg.repository} target="_blank" rel="noreferrer noopener" className="link">
                        {t('about.oss.source')}
                        <ExternalLink size={14} aria-hidden="true" />
                      </a>
                    </p>
                  )}
                  {pkg.licenseText && (
                    <pre className="license-text" tabIndex={0} aria-label={`${t('about.oss.licenseText')}: ${pkg.name}`}>
                      {pkg.licenseText}
                    </pre>
                  )}
                </details>
              </li>
            ))}
          </ul>

          <h3 className="about-title">{t('about.oss.android')}</h3>
          <ul className="licenses-plain">
            {licenses.android.map((item) => (
              <li key={item.name}>
                <a href={item.url} target="_blank" rel="noreferrer noopener" className="link">
                  {item.name}
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
                <span className="badge">{item.license}</span>
              </li>
            ))}
          </ul>
          <ul className="licenses">
            {licenses.androidTexts.map((item) => (
              <li key={item.names[0]}>
                <details>
                  <summary>
                    <span className="license-name">{t('about.oss.licenseText')}</span>
                    <span className="badge">{item.license}</span>
                  </summary>
                  <p className="muted small">{item.names.join(', ')}</p>
                  <pre className="license-text" tabIndex={0} aria-label={`${t('about.oss.licenseText')}: ${item.names.join(', ')}`}>
                    {item.text}
                  </pre>
                </details>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
