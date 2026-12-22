import { typeIcon } from '../data/catalog';
import type { Category } from '../types';

/** Generic icon for an entry's type on a wash of its category colour. */
export function EntryIcon({ category, type, size = 40 }: { category: Category; type: string; size?: number }) {
  const Icon = typeIcon(category, type);
  return (
    <span className="entry-icon" data-cat={category} style={{ width: size, height: size }} aria-hidden="true">
      <Icon size={Math.round(size * 0.5)} strokeWidth={1.9} />
    </span>
  );
}
