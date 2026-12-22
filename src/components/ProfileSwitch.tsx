import { ChevronDown, Users } from 'lucide-react';
import { useStore } from '../state/store';
import { ALL_PROFILES } from '../types';

/** Menu to choose whose entries are shown. Hidden as long as there is only one profile. */
export function ProfileSwitch() {
  const { t, profile, profileList, updateSettings } = useStore();
  if (profileList.length < 2) return null;
  return (
    <div className="profile-switch">
      <Users size={18} aria-hidden="true" />
      <select
        value={profile}
        aria-label={t('profile.switch')}
        onChange={(event) => updateSettings({ profile: event.target.value })}
      >
        {profileList.map((option) => (
          <option key={option.id} value={option.id}>{option.name}</option>
        ))}
        <option value={ALL_PROFILES}>{t('profile.all')}</option>
      </select>
      <ChevronDown size={16} aria-hidden="true" />
    </div>
  );
}
