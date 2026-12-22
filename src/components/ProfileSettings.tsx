import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { profileOf } from '../lib/profiles';
import { MAX_PROFILES, MAX_PROFILE_NAME } from '../lib/storage';
import { useStore } from '../state/store';
import { useSync } from '../state/sync';
import { DEFAULT_PROFILE } from '../types';
import { useToast } from './Toast';

export function ProfileSettings() {
  const { t, entries, profileList, addProfile, renameProfile, deleteProfile } = useStore();
  const sync = useSync();
  const toast = useToast();
  const [name, setName] = useState('');
  /** What is open in the list: one profile is renamed or about to be deleted. */
  const [open, setOpen] = useState<{ id: string; action: 'rename' | 'delete' } | null>(null);
  const [draft, setDraft] = useState('');

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    addProfile(name.trim());
    toast(t('profile.added', { name: name.trim() }));
    setName('');
  };

  const rename = (event: FormEvent, id: string) => {
    event.preventDefault();
    if (!draft.trim()) return;
    renameProfile(id, draft.trim());
    setOpen(null);
  };

  const remove = (id: string) => {
    deleteProfile(id);
    setOpen(null);
    toast(t('profile.deleted'));
  };

  return (
    <section className="card" aria-labelledby="profiles-title">
      <h2 className="card-title" id="profiles-title">{t('profile.title')}</h2>
      <p>{t('profile.text')}</p>

      <ul className="manage-list">
        {profileList.map((profile) => {
          const count = entries.filter((entry) => profileOf(entry, profileList) === profile.id).length;
          const action = open?.id === profile.id ? open.action : null;
          return (
            <li key={profile.id}>
              {action === 'rename' ? (
                <form className="inline-form" onSubmit={(event) => rename(event, profile.id)}>
                  <input
                    className="input"
                    value={draft}
                    maxLength={MAX_PROFILE_NAME}
                    aria-label={t('profile.name')}
                    autoFocus
                    onChange={(event) => setDraft(event.target.value)}
                  />
                  <button type="submit" className="btn btn-primary" disabled={!draft.trim()}>{t('common.save')}</button>
                  <button type="button" className="btn" onClick={() => setOpen(null)}>{t('common.cancel')}</button>
                </form>
              ) : (
                <div className="manage-row">
                  <span className="manage-name">
                    {profile.name}
                    <span className="muted small">{t('profile.count', { count })}</span>
                  </span>
                  <button
                    className="icon-btn"
                    aria-label={t('profile.rename', { name: profile.name })}
                    onClick={() => {
                      setDraft(profile.name);
                      setOpen({ id: profile.id, action: 'rename' });
                    }}
                  >
                    <Pencil size={18} aria-hidden="true" />
                  </button>
                  {profile.id !== DEFAULT_PROFILE && (
                    <button
                      className="icon-btn"
                      aria-label={t('profile.delete', { name: profile.name })}
                      aria-expanded={action === 'delete'}
                      onClick={() => setOpen(action === 'delete' ? null : { id: profile.id, action: 'delete' })}
                    >
                      <Trash2 size={18} aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
              {action === 'delete' && (
                <div className="manage-confirm">
                  <p>
                    {t('profile.delete.text', { name: profile.name, count })}
                    {sync.config && ` ${t('profile.delete.synced')}`}
                  </p>
                  <div className="button-row">
                    <button className="btn btn-danger" onClick={() => remove(profile.id)}>{t('form.delete.confirm')}</button>
                    <button className="btn" onClick={() => setOpen(null)}>{t('common.cancel')}</button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {profileList.length < MAX_PROFILES && (
        <form className="inline-form" onSubmit={add}>
          <input
            className="input"
            value={name}
            maxLength={MAX_PROFILE_NAME}
            placeholder={t('profile.placeholder')}
            aria-label={t('profile.name')}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" className="btn" disabled={!name.trim()}>
            <Plus size={18} aria-hidden="true" />
            {t('profile.add')}
          </button>
        </form>
      )}
    </section>
  );
}
