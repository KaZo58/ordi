interface Synced {
  id: string;
  updatedAt: string;
}

export interface SyncedState<E extends Synced, P extends Synced = Synced> {
  entries: E[];
  profiles: P[];
  /** Tombstones: id of a deleted entry or profile → time of deletion (ISO 8601). */
  deleted: Record<string, string>;
}

/** Data as it may arrive from an app before version 0.4, which knows no profiles. */
type Incoming<E extends Synced, P extends Synced> = Omit<SyncedState<E, P>, 'profiles'> & { profiles?: P[] };

export function mergeState<E extends Synced, P extends Synced = Synced>(
  a: Incoming<E, P>,
  b: Incoming<E, P>,
): SyncedState<E, P>;
