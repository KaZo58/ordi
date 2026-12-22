export interface SyncedState<E extends { id: string; updatedAt: string }> {
  entries: E[];
  /** Tombstones: id of a deleted entry → time of deletion (ISO 8601). */
  deleted: Record<string, string>;
}

export function mergeState<E extends { id: string; updatedAt: string }>(
  a: SyncedState<E>,
  b: SyncedState<E>,
): SyncedState<E>;
