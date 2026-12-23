import { ChevronDown, Users } from 'lucide-react';
import { pageHref } from '../lib/router';
import { useStore } from '../state/store';
import { ALL_PROFILES } from '../types';

const MANAGE = '#manage';

/** Name of what is shown, or null as long as there is only one profile. */
export function useProfileLabel(): string | null {
  const { t, profile, profileList } = useStore();
  if (profileList.length < 2) return null;
  return profile === ALL_PROFILES ? t('profile.all') : (profileList.find((option) => option.id === profile)?.name ?? null);
}

/** Button next to "add": chooses whose entries are shown, and leads to the profile settings. */
export function ProfileSwitch() {
  const { t, profile, profileList, updateSettings } = useStore();
  const label = useProfileLabel();

  const choose = (value: string) => {
    if (value !== MANAGE) {
      updateSettings({ profile: value });
      return;
    }
    window.location.hash = pageHref('settings');
    window.setTimeout(() => document.getElementById('profiles-title')?.scrollIntoView(), 100);
  };

  // A native select lies invisibly on top: it opens the menu people know from their device.
  return (
    <div className="profile-switch">
      <Users size={20} aria-hidden="true" />
      <span className="profile-switch-label" aria-hidden="true">{label ?? t('profile.one')}</span>
      <ChevronDown size={16} aria-hidden="true" />
      <select value={profile} aria-label={t('profile.switch')} onChange={(event) => choose(event.target.value)}>
        {profileList.map((option) => (
          <option key={option.id} value={option.id}>{option.name}</option>
        ))}
        {label && <option value={ALL_PROFILES}>{t('profile.all')}</option>}
        <option value={MANAGE}>{t('profile.manage')}</option>
      </select>
    </div>
  );
}

/** On phones the button has no room for the name, so it is shown below the page title. */
export function ProfileLabel() {
  const label = useProfileLabel();
  return label && <p className="muted page-sub profile-label">{label}</p>;
}
