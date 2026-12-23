import { ALL_PROFILES, DEFAULT_PROFILE, type Entry, type Profile } from '../types.ts';

export interface ProfileOption {
  id: string;
  name: string;
}

/** All profiles to choose from: the default one first, then the others by name. */
export function profileOptions(profiles: readonly Profile[], defaultName: string): ProfileOption[] {
  const main = profiles.find((profile) => profile.id === DEFAULT_PROFILE);
  const others = profiles
    .filter((profile) => profile.id !== DEFAULT_PROFILE)
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [{ id: DEFAULT_PROFILE, name: main?.name ?? defaultName }, ...others];
}

/**
 * The profile an entry is shown in. Entries of a profile that no longer exists (deleted on another
 * device in the meantime) appear in the default profile, so they are never hidden.
 */
export function profileOf(entry: Pick<Entry, 'profileId'>, options: readonly ProfileOption[]): string {
  return entry.profileId && options.some((option) => option.id === entry.profileId) ? entry.profileId : DEFAULT_PROFILE;
}

/** The chosen profile, or the default one when the choice no longer exists. */
export function resolveProfile(choice: string, options: readonly ProfileOption[]): string {
  if (options.length === 1) return DEFAULT_PROFILE;
  if (choice === ALL_PROFILES || options.some((option) => option.id === choice)) return choice;
  return DEFAULT_PROFILE;
}

export function entriesOf(entries: readonly Entry[], profile: string, options: readonly ProfileOption[]): readonly Entry[] {
  if (profile === ALL_PROFILES || options.length === 1) return entries;
  return entries.filter((entry) => profileOf(entry, options) === profile);
}
