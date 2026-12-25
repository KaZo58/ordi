import { ChevronDown, Search, Tag } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CUSTOM_TYPE, SUBSCRIPTION_GROUPS, TYPES, findType, type TypeDef } from '../data/catalog';
import { typeLabel } from '../i18n';
import { useStore } from '../state/store';
import type { Category } from '../types';

interface Props {
  category: Category;
  /** Selected type id, `custom`, or an empty string when nothing is chosen yet. */
  value: string;
  onSelect: (type: string) => void;
}

const SEARCH_THRESHOLD = 24;

/** All types of a category as buttons, with a search field when there are many. */
export function TypeOptions({ category, value, onSelect, labelledBy }: Props & { labelledBy: string }) {
  const { t } = useStore();
  const [query, setQuery] = useState('');

  const types = TYPES[category];
  const needle = query.trim().toLowerCase();
  const matches = useMemo(
    () => types.filter((type) => typeLabel(t, category, type.id).toLowerCase().includes(needle)),
    [types, needle, t, category],
  );

  const groups: { key: string; title?: string; items: TypeDef[] }[] =
    category === 'subscription'
      ? SUBSCRIPTION_GROUPS.map((group) => ({
          key: group,
          title: t(`group.${group}`),
          items: matches.filter((type) => type.group === group),
        })).filter((group) => group.items.length > 0)
      : [{ key: 'all', items: matches }];

  return (
    <div className="type-options" role="group" aria-labelledby={labelledBy}>
      {types.length > SEARCH_THRESHOLD && (
        <div className="search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('form.type.search')}
            aria-label={t('form.type.search')}
          />
        </div>
      )}
      {groups.map((group) => (
        <div key={group.key} className="type-group">
          {group.title && <div className="type-group-title">{group.title}</div>}
          <div className="chips">
            {group.items.map((type) => {
              const Icon = type.icon;
              return (
                <button
                  key={type.id}
                  type="button"
                  className="chip"
                  aria-pressed={type.id === value}
                  onClick={() => onSelect(type.id)}
                >
                  <Icon size={16} aria-hidden="true" />
                  {typeLabel(t, category, type.id)}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <div className="chips">
        <button
          type="button"
          className="chip"
          aria-pressed={value === CUSTOM_TYPE}
          onClick={() => onSelect(CUSTOM_TYPE)}
        >
          <Tag size={16} aria-hidden="true" />
          {t('form.type.custom')}
        </button>
      </div>
    </div>
  );
}

export function TypePicker({ category, value, onSelect }: Props) {
  const { t } = useStore();
  const [open, setOpen] = useState(value === '');

  const select = (type: string) => {
    onSelect(type);
    setOpen(false);
  };

  const SelectedIcon = (value && findType(category, value)?.icon) || Tag;
  const selectedLabel = value ? typeLabel(t, category, value) : '';

  return (
    <div className="type-picker">
      <span className="label" id="type-picker-label">{t('form.type')}</span>
      {!open ? (
        <button
          type="button"
          className="type-current"
          aria-labelledby="type-picker-label type-picker-current"
          aria-expanded="false"
          onClick={() => setOpen(true)}
        >
          <SelectedIcon size={18} aria-hidden="true" />
          <span id="type-picker-current">{selectedLabel}</span>
          <ChevronDown size={18} aria-hidden="true" className="type-current-chevron" />
        </button>
      ) : (
        <TypeOptions category={category} value={value} onSelect={select} labelledBy="type-picker-label" />
      )}
    </div>
  );
}
