// Merges two copies of the synced data. Used by the app and by the sync server,
// so both sides always agree on the result.
//
// Every entry and every profile carries `updatedAt`, every deletion leaves a tombstone
// (`deleted[id] = time of deletion`; ids are unique across entries and profiles). For each id
// the newest change wins; when an edit and a deletion have the same time, the deletion wins.
// Merging is order-independent for the outcome and can be repeated safely.
//
// Apps before version 0.4 send no profiles. That means "unknown", not "none": nothing is lost.

/** The newest version of each item. */
function newest(a, b) {
  const items = new Map();
  for (const item of [...a, ...b]) {
    const current = items.get(item.id);
    if (!current || item.updatedAt > current.updatedAt) items.set(item.id, item);
  }
  return items;
}

export function mergeState(a, b) {
  const entries = newest(a.entries, b.entries);
  const profiles = newest(a.profiles ?? [], b.profiles ?? []);

  const deleted = new Map();
  for (const source of [a.deleted, b.deleted]) {
    for (const [id, at] of Object.entries(source)) {
      const current = deleted.get(id);
      if (!current || at > current) deleted.set(id, at);
    }
  }

  for (const items of [entries, profiles]) {
    for (const [id, item] of items) {
      const at = deleted.get(id);
      if (!at) continue;
      if (at >= item.updatedAt) items.delete(id);
      else deleted.delete(id); // edited (or restored) after it was deleted
    }
  }

  return {
    entries: [...entries.values()],
    profiles: [...profiles.values()],
    deleted: Object.fromEntries(deleted),
  };
}
