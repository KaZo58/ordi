import { Trash2, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CUSTOM_TYPE, findType } from '../data/catalog';
import { typeLabel } from '../i18n';
import { amountToInput, parseAmount } from '../lib/amount';
import { DEFAULT_RENEWAL_MONTHS, termInfo } from '../lib/calc';
import { closeEditor, type EditorRoute, type Page } from '../lib/router';
import { profileOf } from '../lib/profiles';
import { useStore, type EntryDraft } from '../state/store';
import {
  ALL_PROFILES, BILLING_CYCLES, CATEGORIES, DEFAULT_PROFILE, PERIOD_UNITS,
  type BillingCycle, type Category, type Entry, type EntryStatus, type Language, type PeriodUnit,
} from '../types';
import { Segmented } from './Segmented';
import { useToast } from './Toast';
import { TypePicker } from './TypePicker';

interface FormState {
  profileId: string;
  category: Category;
  type: string;
  customType: string;
  name: string;
  provider: string;
  amount: string;
  cycle: BillingCycle;
  startDate: string;
  nextPayment: string;
  endDate: string;
  autoRenew: boolean;
  renewalMonths: string;
  noticeValue: string;
  noticeUnit: PeriodUnit;
  reference: string;
  notes: string;
  status: EntryStatus;
}

type Errors = Partial<Record<'name' | 'amount' | 'endDate', string>>;

function emptyForm(category: Category, profileId: string): FormState {
  return {
    profileId,
    category,
    type: '',
    customType: '',
    name: '',
    provider: '',
    amount: '',
    cycle: category === 'insurance' ? 'yearly' : 'monthly',
    startDate: '',
    nextPayment: '',
    endDate: '',
    autoRenew: true,
    renewalMonths: String(DEFAULT_RENEWAL_MONTHS),
    noticeValue: '',
    noticeUnit: 'months',
    reference: '',
    notes: '',
    status: 'active',
  };
}

function formFromEntry(entry: Entry, language: Language, profileId: string): FormState {
  return {
    profileId,
    category: entry.category,
    type: entry.type,
    customType: entry.customType ?? '',
    name: entry.name,
    provider: entry.provider ?? '',
    amount: amountToInput(entry.amount, language),
    cycle: entry.cycle,
    startDate: entry.startDate ?? '',
    nextPayment: entry.nextPayment ?? '',
    endDate: entry.endDate ?? '',
    autoRenew: entry.autoRenew,
    renewalMonths: String(entry.renewalMonths ?? DEFAULT_RENEWAL_MONTHS),
    noticeValue: entry.noticeValue ? String(entry.noticeValue) : '',
    noticeUnit: entry.noticeUnit ?? 'months',
    reference: entry.reference ?? '',
    notes: entry.notes ?? '',
    status: entry.status,
  };
}

function wholeNumber(text: string, max: number): number | undefined {
  const value = Number.parseInt(text, 10);
  return Number.isFinite(value) && value > 0 && value <= max ? value : undefined;
}

function toDraft(form: FormState, amount: number): EntryDraft {
  const type = form.type || CUSTOM_TYPE;
  const noticeValue = wholeNumber(form.noticeValue, 3650);
  return {
    profileId: form.profileId === DEFAULT_PROFILE ? undefined : form.profileId,
    category: form.category,
    type,
    customType: type === CUSTOM_TYPE ? form.customType.trim() || undefined : undefined,
    name: form.name.trim(),
    provider: form.provider.trim() || undefined,
    amount,
    cycle: form.cycle,
    startDate: form.startDate || undefined,
    nextPayment: form.nextPayment || undefined,
    endDate: form.endDate || undefined,
    autoRenew: form.autoRenew,
    renewalMonths: form.autoRenew ? wholeNumber(form.renewalMonths, 600) : undefined,
    noticeValue,
    noticeUnit: noticeValue ? form.noticeUnit : undefined,
    reference: form.reference.trim() || undefined,
    notes: form.notes.trim() || undefined,
    status: form.status,
  };
}

function Field({
  label, hint, error, optional, children,
}: {
  label: string;
  hint?: string;
  error?: string;
  optional?: string;
  children: (ids: { id: string; describedBy?: string }) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
        {optional && <span className="label-optional"> · {optional}</span>}
      </label>
      {children({ id, describedBy })}
      {error && <p className="field-error" id={errorId}>{error}</p>}
      {hint && <p className="field-hint" id={hintId}>{hint}</p>}
    </div>
  );
}

export function EntryEditor({ page, editor }: { page: Page; editor: EditorRoute }) {
  const { entries, settings, profile, profileList, today, t, fmt, addEntry, updateEntry, deleteEntry } = useStore();
  const toast = useToast();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const existing = editor.mode === 'edit' ? entries.find((entry) => entry.id === editor.id) : undefined;
  const missing = editor.mode === 'edit' && !existing;

  const [form, setForm] = useState<FormState>(() =>
    existing
      ? formFromEntry(existing, settings.language, profileOf(existing, profileList))
      : emptyForm(editor.mode === 'new' ? editor.category : 'contract', profile === ALL_PROFILES ? DEFAULT_PROFILE : profile),
  );
  const [errors, setErrors] = useState<Errors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const closing = useRef(false);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    closeEditor(page);
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    if (missing && !closing.current) {
      toast(t('form.notFound'));
      close();
    }
    // Deliberately keyed on `missing` only: react to the entry disappearing, not to every render.
  }, [missing]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  /** Label a type would give the entry by default, used to pre-fill the name. */
  const defaultName = (category: Category, type: string) =>
    type && type !== CUSTOM_TYPE ? typeLabel(t, category, type) : '';

  const selectType = (type: string) => {
    setForm((current) => {
      const previousDefault = defaultName(current.category, current.type);
      const previousBrand = findType(current.category, current.type)?.brand ?? '';
      const nextBrand = findType(current.category, type)?.brand ?? '';
      // Keep anything the user typed; only replace text that was filled in automatically.
      const name = current.name === '' || current.name === previousDefault ? defaultName(current.category, type) : current.name;
      const provider = current.provider === '' || current.provider === previousBrand ? nextBrand : current.provider;
      return { ...current, type, name, provider };
    });
  };

  const selectCategory = (category: Category) => {
    setForm((current) => {
      if (category === current.category) return current;
      const previousDefault = defaultName(current.category, current.type);
      const previousBrand = findType(current.category, current.type)?.brand ?? '';
      return {
        ...current,
        category,
        type: '',
        customType: '',
        name: current.name === previousDefault ? '' : current.name,
        provider: current.provider === previousBrand ? '' : current.provider,
      };
    });
  };

  /** Live explanation of what the entered term means. */
  const termPreview = useMemo(() => {
    if (!form.endDate || form.status !== 'active') return null;
    const draft = toDraft(form, 0);
    const info = termInfo({ ...draft, id: 'preview', createdAt: '', updatedAt: '' }, today);
    if (!info) return null;
    if (info.kind === 'ends') {
      return info.termEnd >= today ? t('event.ends.long', { date: fmt.date(info.termEnd) }) : null;
    }
    if (!info.cancelBy || !info.cancelEffective) return null;
    return t('event.cancelBy.effect', { date: fmt.date(info.cancelBy), end: fmt.date(info.cancelEffective) });
  }, [form, today, t, fmt]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Errors = {};
    const amount = parseAmount(form.amount);
    if (!form.name.trim()) nextErrors.name = t('form.error.name');
    if (amount === null) nextErrors.amount = t('form.error.amount');
    if (form.startDate && form.endDate && form.endDate < form.startDate) {
      nextErrors.endDate = t('form.error.endBeforeStart');
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || amount === null) {
      // Move focus to the first problem so it is announced and visible.
      window.requestAnimationFrame(() => {
        dialogRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      });
      return;
    }
    const draft = toDraft(form, amount);
    if (existing) updateEntry(existing.id, draft);
    else addEntry(draft);
    toast(t('form.saved'));
    close();
  };

  const remove = () => {
    if (!existing) return;
    deleteEntry(existing.id);
    toast(t('form.deleted'));
    close();
  };

  const optional = t('common.optional');

  return (
    <dialog
      ref={dialogRef}
      className="editor"
      aria-labelledby="editor-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <form className="editor-form" onSubmit={submit} noValidate>
        <header className="editor-head">
          <h2 id="editor-title">{existing ? t('form.title.edit') : t('form.title.new')}</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label={t('common.close')}>
            <X size={22} aria-hidden="true" />
          </button>
        </header>

        <div className="editor-body">
          <Segmented
            label={t('form.category')}
            options={CATEGORIES.map((category) => ({ value: category, label: t(`category.${category}.one`) }))}
            value={form.category}
            onChange={selectCategory}
          />

          {profileList.length > 1 && (
            <Field label={t('profile.one')}>
              {({ id }) => (
                <select id={id} className="input" value={form.profileId} onChange={(event) => set('profileId', event.target.value)}>
                  {profileList.map((option) => (
                    <option key={option.id} value={option.id}>{option.name}</option>
                  ))}
                </select>
              )}
            </Field>
          )}

          <TypePicker key={form.category} category={form.category} value={form.type} onSelect={selectType} />

          {form.type === CUSTOM_TYPE && (
            <Field label={t('form.type.customLabel')} optional={optional}>
              {({ id }) => (
                <input
                  id={id}
                  className="input"
                  value={form.customType}
                  maxLength={60}
                  placeholder={t('form.type.customPlaceholder')}
                  onChange={(event) => set('customType', event.target.value)}
                />
              )}
            </Field>
          )}

          <Field label={t('form.name')} error={errors.name}>
            {({ id, describedBy }) => (
              <input
                id={id}
                className="input"
                value={form.name}
                maxLength={120}
                required
                aria-invalid={errors.name ? true : undefined}
                aria-describedby={describedBy}
                placeholder={t('form.name.placeholder')}
                onChange={(event) => set('name', event.target.value)}
              />
            )}
          </Field>

          <Field label={t('form.provider')} optional={optional}>
            {({ id }) => (
              <input
                id={id}
                className="input"
                value={form.provider}
                maxLength={120}
                autoComplete="organization"
                placeholder={t('form.provider.placeholder')}
                onChange={(event) => set('provider', event.target.value)}
              />
            )}
          </Field>

          <div className="field-row">
            <Field label={`${t('form.amount')} (${settings.currency})`} error={errors.amount}>
              {({ id, describedBy }) => (
                <input
                  id={id}
                  className="input"
                  value={form.amount}
                  inputMode="decimal"
                  required
                  aria-invalid={errors.amount ? true : undefined}
                  aria-describedby={describedBy}
                  placeholder={settings.language === 'de' ? '0,00' : '0.00'}
                  onChange={(event) => set('amount', event.target.value)}
                />
              )}
            </Field>
            <Field label={t('form.cycle')}>
              {({ id }) => (
                <select
                  id={id}
                  className="input"
                  value={form.cycle}
                  onChange={(event) => set('cycle', event.target.value as BillingCycle)}
                >
                  {BILLING_CYCLES.map((cycle) => (
                    <option key={cycle} value={cycle}>{t(`cycle.${cycle}`)}</option>
                  ))}
                </select>
              )}
            </Field>
          </div>

          <h3 className="editor-section">{t('form.section.dates')}</h3>

          <div className="field-row field-row-stack">
            <Field label={t('form.startDate')} optional={optional}>
              {({ id }) => (
                <input
                  id={id}
                  className="input"
                  type="date"
                  value={form.startDate}
                  onChange={(event) => set('startDate', event.target.value)}
                />
              )}
            </Field>
            <Field label={t('form.nextPayment')} optional={optional} hint={t('form.nextPayment.hint')}>
              {({ id, describedBy }) => (
                <input
                  id={id}
                  className="input"
                  type="date"
                  value={form.nextPayment}
                  aria-describedby={describedBy}
                  onChange={(event) => set('nextPayment', event.target.value)}
                />
              )}
            </Field>
          </div>

          <Field label={t('form.endDate')} optional={optional} hint={t('form.endDate.hint')} error={errors.endDate}>
            {({ id, describedBy }) => (
              <input
                id={id}
                className="input"
                type="date"
                value={form.endDate}
                aria-invalid={errors.endDate ? true : undefined}
                aria-describedby={describedBy}
                onChange={(event) => set('endDate', event.target.value)}
              />
            )}
          </Field>

          <label className="switch-row">
            <span>
              <span className="switch-title">{t('form.autoRenew')}</span>
              <span className="field-hint">{t('form.autoRenew.hint')}</span>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              checked={form.autoRenew}
              onChange={(event) => set('autoRenew', event.target.checked)}
            />
          </label>

          {form.autoRenew && (
            <div className="field-row field-row-stack">
              <Field label={t('form.renewalMonths')}>
                {({ id }) => (
                  <input
                    id={id}
                    className="input"
                    inputMode="numeric"
                    value={form.renewalMonths}
                    maxLength={3}
                    onChange={(event) => set('renewalMonths', event.target.value.replace(/\D/g, ''))}
                  />
                )}
              </Field>
              <fieldset className="field notice">
                <legend className="label">
                  {t('form.notice')}
                  <span className="label-optional"> · {optional}</span>
                </legend>
                <div className="notice-inputs">
                  <input
                    className="input"
                    inputMode="numeric"
                    value={form.noticeValue}
                    maxLength={4}
                    placeholder="0"
                    aria-label={t('form.notice')}
                    onChange={(event) => set('noticeValue', event.target.value.replace(/\D/g, ''))}
                  />
                  <select
                    className="input"
                    value={form.noticeUnit}
                    aria-label={t('form.notice')}
                    onChange={(event) => set('noticeUnit', event.target.value as PeriodUnit)}
                  >
                    {PERIOD_UNITS.map((unit) => (
                      <option key={unit} value={unit}>{t(`unit.${unit}`)}</option>
                    ))}
                  </select>
                </div>
              </fieldset>
            </div>
          )}

          {termPreview && <p className="term-preview" role="status">{termPreview}</p>}

          <h3 className="editor-section">{t('form.section.more')}</h3>

          <Field label={t('form.reference')} optional={optional}>
            {({ id }) => (
              <input
                id={id}
                className="input"
                value={form.reference}
                maxLength={120}
                autoComplete="off"
                onChange={(event) => set('reference', event.target.value)}
              />
            )}
          </Field>

          <Field label={t('form.notes')} optional={optional}>
            {({ id }) => (
              <textarea
                id={id}
                className="input"
                rows={3}
                value={form.notes}
                maxLength={4000}
                onChange={(event) => set('notes', event.target.value)}
              />
            )}
          </Field>

          <Segmented
            label={t('form.status')}
            showLabel
            options={[
              { value: 'active', label: t('status.active') },
              { value: 'cancelled', label: t('status.cancelled') },
            ]}
            value={form.status}
            onChange={(status) => set('status', status)}
          />
          {form.status === 'cancelled' && <p className="field-hint">{t('form.status.cancelled.hint')}</p>}
        </div>

        <footer className="editor-foot">
          {existing &&
            (confirmDelete ? (
              <button type="button" className="btn btn-danger" onClick={remove}>
                <Trash2 size={18} aria-hidden="true" />
                {t('form.delete.confirm')}
              </button>
            ) : (
              <button type="button" className="btn btn-ghost-danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={18} aria-hidden="true" />
                {t('common.delete')}
              </button>
            ))}
          <span className="editor-foot-spacer" />
          <button type="button" className="btn" onClick={confirmDelete ? () => setConfirmDelete(false) : close}>
            {t('common.cancel')}
          </button>
          {!confirmDelete && (
            <button type="submit" className="btn btn-primary">
              {t('common.save')}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  );
}
