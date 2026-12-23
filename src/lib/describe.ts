import type { Formatters, Translate } from '../i18n';
import type { Entry, ISODate } from '../types.ts';
import { SOON_DAYS, isRunning, termInfo } from './calc.ts';
import { diffDays } from './dates.ts';

export type Tone = 'neutral' | 'soon' | 'ended';

export interface TermNote {
  text: string;
  tone: Tone;
  /** Date the note is about, used for sorting. */
  date: ISODate;
}

export function relativeDays(t: Translate, days: number): string {
  if (days <= 0) return t('relative.today');
  if (days === 1) return t('relative.tomorrow');
  return t('relative.inDays', { days });
}

/** The one line about an entry's term that matters most right now. */
export function termNote(entry: Entry, today: ISODate, t: Translate, fmt: Formatters): TermNote | null {
  if (!isRunning(entry, today)) {
    if (!entry.endDate) return null;
    return { text: t('event.ended.long', { date: fmt.date(entry.endDate) }), tone: 'ended', date: entry.endDate };
  }
  const term = termInfo(entry, today);
  if (!term) return null;

  if (term.kind === 'ends') {
    const days = diffDays(term.termEnd, today);
    return {
      text: `${t('event.ends.long', { date: fmt.date(term.termEnd) })} · ${relativeDays(t, days)}`,
      tone: days <= SOON_DAYS ? 'soon' : 'neutral',
      date: term.termEnd,
    };
  }
  if (term.missed || !term.cancelBy) {
    return { text: t('event.renews.long', { date: fmt.date(term.termEnd) }), tone: 'neutral', date: term.termEnd };
  }
  const days = diffDays(term.cancelBy, today);
  return {
    text: `${t('event.cancelBy.long', { date: fmt.date(term.cancelBy) })} · ${relativeDays(t, days)}`,
    tone: days <= SOON_DAYS ? 'soon' : 'neutral',
    date: term.cancelBy,
  };
}
