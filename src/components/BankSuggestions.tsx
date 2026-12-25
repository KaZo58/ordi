import { ChevronDown, ListPlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CUSTOM_TYPE, findType } from '../data/catalog';
import { typeLabel } from '../i18n';
import type { Transaction } from '../lib/bank';
import { findRecurring, hiddenId, loadHidden, saveHidden, withoutExisting, type Kind, type Suggestion } from '../lib/recurring';
import { useStore } from '../state/store';
import { ALL_PROFILES, CATEGORIES, DEFAULT_PROFILE, type Category } from '../types';
import { ChoiceDialog } from './ChoiceDialog';
import { EntryIcon } from './EntryIcon';
import { useToast } from './Toast';
import { TypeOptions } from './TypePicker';

interface Choice {
  category: Category;
  type: string;
  selected: boolean;
}

/** Contracts, insurance and subscriptions found in the transactions, to be added with one tap. */
export function BankSuggestions({ transactions, corrections, onCorrect }: {
  transactions: readonly Transaction[];
  corrections: Readonly<Record<string, Kind>>;
  /** Remembers a correction for the next time. Throws when that failed. */
  onCorrect: (key: string, kind: Kind) => Promise<void>;
}) {
  const { t, fmt, settings, entries, profile, profileList, addEntry } = useStore();
  const toast = useToast();
  const [hidden, setHidden] = useState(loadHidden);
  /** What the user changed, by suggestion. */
  const [choices, setChoices] = useState<Record<string, Partial<Choice>>>({});
  /** The open window. `category` is what was picked there; it counts once a type is picked or the window is closed. */
  const [editing, setEditing] = useState<{ suggestion: Suggestion; step: 'category' | 'type'; category: Category } | null>(null);
  /** Where a suggestion was shown first. It stays there when it is sorted differently, so that nothing jumps. */
  const [homes] = useState(() => new Map<string, string>());

  const found = useMemo(
    () => findRecurring(transactions, settings.currency, corrections),
    [transactions, settings.currency, corrections],
  );
  const open = useMemo(
    () => withoutExisting(found, entries).filter((s) => !hidden.includes(hiddenId(s))),
    [found, entries, hidden],
  );
  if (transactions.length === 0) return null;

  // Only what was recognised is chosen from the start.
  const choiceOf = (s: Suggestion): Choice => ({ category: s.category, type: s.type, selected: s.known && !s.uncertain, ...choices[s.id] });
  const change = (id: string, patch: Partial<Choice>) => setChoices((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
  const selected = open.filter((s) => choiceOf(s).selected);

  const sortAs = async (s: Suggestion, category: Category, type: string) => {
    setEditing(null);
    const before = choiceOf(s);
    if (category === before.category && type === before.type) return;
    change(s.id, { category, type, selected: true });
    try {
      await onCorrect(s.ruleKey, { category, type });
      toast(t('suggest.remembered'));
    } catch {
      toast(t('suggest.notRemembered'));
    }
  };

  const add = () => {
    for (const s of selected) {
      const { category, type } = choiceOf(s);
      addEntry({
        profileId: profile === ALL_PROFILES || profile === DEFAULT_PROFILE ? undefined : profile,
        category,
        type,
        name: findType(category, type)?.brand ?? s.merchant.slice(0, 120),
        provider: s.merchant.slice(0, 120),
        amount: s.amount,
        cycle: s.cycle,
        nextPayment: s.lastPayment,
        autoRenew: true,
        status: 'active',
      });
    }
    toast(t('suggest.added', { count: selected.length }));
  };

  const pickCategory = (category: Category) => {
    if (!editing) return;
    if (category === choiceOf(editing.suggestion).category) setEditing(null);
    else setEditing({ ...editing, step: 'type', category });
  };

  const close = () => {
    if (!editing) return;
    const { suggestion, category } = editing;
    if (category === choiceOf(suggestion).category) setEditing(null);
    else void sortAs(suggestion, category, CUSTOM_TYPE);
  };

  const hide = (s: Suggestion) => {
    setEditing(null);
    const next = [...hidden, hiddenId(s)];
    setHidden(next);
    saveHidden(next);
  };

  const homeOf = (s: Suggestion) => {
    const home = homes.get(s.id) ?? (s.uncertain ? 'uncertain' : s.known ? s.category : 'unknown');
    homes.set(s.id, home);
    return home;
  };
  const groups = [
    ...CATEGORIES.map((category) => ({ key: category as string, title: t(`category.${category}`) })),
    { key: 'unknown', title: t('suggest.unknown') },
    { key: 'uncertain', title: t('suggest.uncertain') },
  ].map((group) => ({ ...group, list: open.filter((s) => homeOf(s) === group.key) })).filter((group) => group.list.length > 0);

  return (
    <section className="card suggestions" aria-labelledby="suggest-title">
      <h2 className="card-title" id="suggest-title">{t('suggest.title')}</h2>
      <p>{t(open.length > 0 ? 'suggest.text' : found.length > 0 ? 'suggest.none' : 'suggest.nothing')}</p>
      {groups.map((group) => (
        <div key={group.key} role="group" aria-label={group.title}>
          <h3 className="suggest-group">{group.title}</h3>
          {group.key === 'unknown' && <p className="field-hint">{t('suggest.unknown.hint')}</p>}
          {group.key === 'uncertain' && <p className="field-hint">{t('suggest.uncertain.hint')}</p>}
          <ul>
            {group.list.map((s) => {
              const choice = choiceOf(s);
              return (
                <li key={s.id} className="suggestion">
                  <label className="suggest-row">
                    <input
                      type="checkbox"
                      checked={choice.selected}
                      onChange={(event) => change(s.id, { selected: event.target.checked })}
                    />
                    <EntryIcon category={choice.category} type={choice.type} size={36} />
                    <span className="entry-body">
                      <span className="transaction-name">{s.merchant}</span>
                      <span className="muted small">
                        {t(s.count === 1 ? 'suggest.seenOnce' : 'suggest.seen', { count: s.count, date: fmt.date(s.lastPayment) })}
                        {s.varies && ` · ${t('suggest.varies')}`}
                      </span>
                    </span>
                    <span className="entry-cost">
                      <span className="entry-amount">{fmt.money(s.amount)}</span>
                      <span className="entry-cycle">{t(`cycle.short.${s.cycle}`)}</span>
                    </span>
                  </label>
                  <div className="suggest-kind">
                    <button
                      className="kind-btn"
                      aria-haspopup="dialog"
                      aria-label={`${t('form.category')}: ${t(`category.${choice.category}.one`)}, ${s.merchant}`}
                      onClick={() => setEditing({ suggestion: s, step: 'category', category: choice.category })}
                    >
                      <span>{t(`category.${choice.category}.one`)}</span>
                      <ChevronDown size={16} aria-hidden="true" />
                    </button>
                    <button
                      className="kind-btn"
                      aria-haspopup="dialog"
                      aria-label={`${t('form.type')}: ${typeLabel(t, choice.category, choice.type)}, ${s.merchant}`}
                      onClick={() => setEditing({ suggestion: s, step: 'type', category: choice.category })}
                    >
                      <span>{typeLabel(t, choice.category, choice.type)}</span>
                      <ChevronDown size={16} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {open.length > 0 && (
        <>
          <div className="button-row">
            <button className="btn btn-primary" disabled={selected.length === 0} onClick={add}>
              <ListPlus size={18} aria-hidden="true" />
              {t('suggest.add', { count: selected.length })}
            </button>
          </div>
          <p className="field-hint">
            {profileList.length > 1 && `${t('suggest.profile', {
              name: profileList.find((p) => p.id === (profile === ALL_PROFILES ? DEFAULT_PROFILE : profile))?.name ?? '',
            })} `}
            {t('suggest.after')}
          </p>
        </>
      )}
      {editing && (
        <ChoiceDialog
          title={t(editing.step === 'category' ? 'form.category' : 'form.type')}
          subtitle={editing.suggestion.merchant}
          onClose={close}
          footer={<button className="btn btn-quiet" onClick={() => hide(editing.suggestion)}>{t('suggest.hide')}</button>}
        >
          {(titleId) => editing.step === 'category' ? (
            <div className="chips" role="group" aria-labelledby={titleId}>
              {CATEGORIES.map((category) => (
                <button
                  key={category}
                  className="chip"
                  aria-pressed={category === editing.category}
                  onClick={() => pickCategory(category)}
                >
                  {t(`category.${category}.one`)}
                </button>
              ))}
            </div>
          ) : (
            <TypeOptions
              category={editing.category}
              value={editing.category === choiceOf(editing.suggestion).category ? choiceOf(editing.suggestion).type : ''}
              onSelect={(type) => void sortAs(editing.suggestion, editing.category, type)}
              labelledBy={titleId}
            />
          )}
        </ChoiceDialog>
      )}
    </section>
  );
}
