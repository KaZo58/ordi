import { AlertTriangle, Ban, CalendarClock, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { EntryIcon } from '../components/EntryIcon';
import { ProfileLabel, ProfileSwitch } from '../components/ProfileSwitch';
import { Segmented } from '../components/Segmented';
import { typeLabel } from '../i18n';
import { isRunning, monthlyCost } from '../lib/calc';
import { termNote, type TermNote, type Tone } from '../lib/describe';
import { openEdit, openNew } from '../lib/router';
import { useStore } from '../state/store';
import { ALL_PROFILES, type Category, type Entry } from '../types';

type Filter = 'all' | 'running' | 'ended';
type Sort = 'name' | 'cost' | 'deadline';

const TONE_ICON = { neutral: CalendarClock, soon: AlertTriangle, ended: Ban } satisfies Record<Tone, unknown>;

interface Row {
  entry: Entry;
  running: boolean;
  monthly: number;
  type: string;
  note: TermNote | null;
}

export function ListPage({ category }: { category: Category }) {
  const { visibleEntries: entries, today, t, fmt } = useStore();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('name');

  const rows = useMemo<Row[]>(
    () =>
      entries
        .filter((entry) => entry.category === category)
        .map((entry) => ({
          entry,
          running: isRunning(entry, today),
          monthly: monthlyCost(entry),
          type: typeLabel(t, entry.category, entry.type, entry.customType),
          note: termNote(entry, today, t, fmt),
        })),
    [entries, category, today, t, fmt],
  );

  const running = rows.filter((row) => row.running);
  const runningMonthly = running.reduce((sum, row) => sum + row.monthly, 0);
  const hasEnded = running.length < rows.length;

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = rows.filter((row) => {
      if (filter === 'running' && !row.running) return false;
      if (filter === 'ended' && row.running) return false;
      if (!needle) return true;
      return [row.entry.name, row.entry.provider ?? '', row.type, row.entry.reference ?? '']
        .some((value) => value.toLowerCase().includes(needle));
    });
    const byName = (a: Row, b: Row) => a.entry.name.localeCompare(b.entry.name);
    return list.sort((a, b) => {
      // Running entries always come before ended ones.
      if (a.running !== b.running) return a.running ? -1 : 1;
      if (sort === 'cost') return b.monthly - a.monthly || byName(a, b);
      if (sort === 'deadline') {
        // Entries without a deadline go last.
        const da = a.note?.date ?? '9999-12-31';
        const db = b.note?.date ?? '9999-12-31';
        return da.localeCompare(db) || byName(a, b);
      }
      return byName(a, b);
    });
  }, [rows, query, filter, sort]);

  const addLabel = t(`list.add.${category}`);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{t(`category.${category}`)}</h1>
          <ProfileLabel />
          {rows.length > 0 && (
            <p className="muted page-sub">
              {t('list.summary', { count: running.length, amount: fmt.money(runningMonthly) })}
            </p>
          )}
        </div>
        <div className="page-actions">
          <ProfileSwitch />
          <button className="btn btn-primary btn-add" onClick={() => openNew(category, category)} aria-label={addLabel}>
            <Plus size={20} aria-hidden="true" />
            <span className="btn-add-label">{addLabel}</span>
          </button>
        </div>
      </header>

      {rows.length === 0 ? (
        <section className="empty-state">
          <EntryIcon category={category} type="" size={56} />
          <h2>{t(`list.empty.${category}`)}</h2>
          <p className="muted">{t('list.empty.hint')}</p>
          <button className="btn btn-primary" onClick={() => openNew(category, category)}>
            <Plus size={18} aria-hidden="true" />
            {addLabel}
          </button>
        </section>
      ) : (
        <>
          <div className="toolbar">
            <div className="search">
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('list.search')}
                aria-label={t('list.search')}
              />
            </div>
            <label className="sort">
              <span className="muted small">{t('list.sort')}</span>
              <select className="input input-compact" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                <option value="name">{t('list.sort.name')}</option>
                <option value="cost">{t('list.sort.cost')}</option>
                <option value="deadline">{t('list.sort.deadline')}</option>
              </select>
            </label>
          </div>

          {hasEnded && (
            <Segmented
              label={t('form.status')}
              options={[
                { value: 'all', label: t('list.filter.all') },
                { value: 'running', label: t('list.filter.running') },
                { value: 'ended', label: t('list.filter.ended') },
              ]}
              value={filter}
              onChange={setFilter}
            />
          )}

          {visible.length === 0 ? (
            <p className="muted empty-note">{t('list.noMatch')}</p>
          ) : (
            <ul className="entry-list">
              {visible.map((row) => (
                <EntryRow key={row.entry.id} row={row} category={category} />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

function EntryRow({ row, category }: { row: Row; category: Category }) {
  const { t, fmt, profile, profileName } = useStore();
  const { entry, running, monthly, type, note } = row;
  const NoteIcon = note ? TONE_ICON[note.tone] : null;
  const details = [type, entry.provider, profile === ALL_PROFILES ? profileName(entry) : null].filter((value) => value && value !== entry.name).join(' · ');
  const badge = !running ? t('status.ended') : entry.status === 'cancelled' ? t('status.cancelled') : null;

  return (
    <li>
      <button
        className={running ? 'entry-row' : 'entry-row is-ended'}
        onClick={() => openEdit(category, entry.id)}
      >
        <EntryIcon category={entry.category} type={entry.type} />
        <span className="entry-body">
          <span className="entry-name">
            {entry.name}
            {badge && <span className="badge">{badge}</span>}
          </span>
          {details && <span className="entry-details">{details}</span>}
        </span>
        <span className="entry-cost">
          <span className="entry-amount">{fmt.money(entry.amount)}</span>
          <span className="entry-cycle">{t(`cycle.short.${entry.cycle}`)}</span>
          {entry.cycle !== 'monthly' && entry.amount > 0 && (
            <span className="entry-monthly">
              ≈ {fmt.money(monthly)} {t('common.perMonth')}
            </span>
          )}
        </span>
        {note && NoteIcon && (
          <span className={note.tone === 'soon' ? 'entry-note is-urgent' : 'entry-note'}>
            <NoteIcon size={14} aria-hidden="true" />
            {note.text}
          </span>
        )}
      </button>
    </li>
  );
}
