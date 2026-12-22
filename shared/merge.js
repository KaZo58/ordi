// Merges two copies of the synced data. Used by the app and by the sync server,
// so both sides always agree on the result.
//
// Every entry carries `updatedAt`, every deletion leaves a tombstone
// (`deleted[id] = time of deletion`). For each id the newest change wins;
// when an edit and a deletion have the same time, the deletion wins.
// Merging is order-independent for the outcome and can be repeated safely.

/**
 * @template {{ id: string, updatedAt: string }} E
 * @param {{ entries: E[], deleted: Record<string, string> }} a
 * @param {{ entries: E[], deleted: Record<string, string> }} b
 * @returns {{ entries: E[], deleted: Record<string, string> }}
 */
export function mergeState(a, b) {
  /** @type {Map<string, E>} */
  const entries = new Map();
  for (const entry of [...a.entries, ...b.entries]) {
    const current = entries.get(entry.id);
    if (!current || entry.updatedAt > current.updatedAt) entries.set(entry.id, entry);
  }

  /** @type {Map<string, string>} */
  const deleted = new Map();
  for (const source of [a.deleted, b.deleted]) {
    for (const [id, at] of Object.entries(source)) {
      const current = deleted.get(id);
      if (!current || at > current) deleted.set(id, at);
    }
  }

  for (const [id, at] of deleted) {
    const entry = entries.get(id);
    if (!entry) continue;
    if (at >= entry.updatedAt) entries.delete(id);
    else deleted.delete(id); // edited (or restored) after it was deleted
  }

  return { entries: [...entries.values()], deleted: Object.fromEntries(deleted) };
}
