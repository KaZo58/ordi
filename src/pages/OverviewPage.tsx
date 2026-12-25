import { AlertTriangle, CalendarClock, CalendarX, Landmark, Plus, Repeat, Wallet, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { AppMark } from '../components/AppMark';
import { EntryIcon } from '../components/EntryIcon';
import { ProfileLabel, ProfileSwitch } from '../components/ProfileSwitch';
import { sampleEntries } from '../data/sample';
import { typeLabel } from '../i18n';
import {
  DEADLINE_HORIZON_DAYS, PAYMENT_HORIZON_DAYS, SOON_DAYS,
  isRunning, monthlyCost, totals, upcomingEvents, type UpcomingEvent, type UpcomingKind,
} from '../lib/calc';
import { relativeDays } from '../lib/describe';
import { openEdit, openNew, pageHref } from '../lib/router';
import { useStore } from '../state/store';
import { useSync } from '../state/sync';
import { ALL_PROFILES, CATEGORIES, DEFAULT_PROFILE } from '../types';

const EVENT_ICON: Record<UpcomingKind, LucideIcon> = {
  cancelBy: CalendarClock,
  renews: Repeat,
  ends: CalendarX,
  payment: Wallet,
};

const TOP_COUNT = 5;

export function OverviewPage() {
  const { entries: allEntries, visibleEntries: entries, today, t, fmt, mergeEntries, profile, profileList } = useStore();

  const sums = useMemo(() => totals(entries, today), [entries, today]);
  const events = useMemo(() => upcomingEvents(entries, today), [entries, today]);
  const deadlineCount = events.filter((event) => event.kind !== 'payment').length;
  const top = useMemo(
    () =>
      entries
        .filter((entry) => isRunning(entry, today) && entry.amount > 0)
        .map((entry) => ({ entry, monthly: monthlyCost(entry) }))
        .sort((a, b) => b.monthly - a.monthly)
        .slice(0, TOP_COUNT),
    [entries, today],
  );
  const topMax = top[0]?.monthly ?? 0;

  if (entries.length === 0 && allEntries.length > 0) {
    return (
      <>
        <PageHead />
        <section className="empty-state">
          <h2>{t('profile.empty')}</h2>
          <p className="muted">{t('list.empty.hint')}</p>
          <AddButtons />
        </section>
      </>
    );
  }

  if (entries.length === 0) {
    const profileId = profile === ALL_PROFILES || profile === DEFAULT_PROFILE ? undefined : profile;
    const addSample = () =>
      mergeEntries(
        sampleEntries(today, (category, type) => typeLabel(t, category, type)).map((entry) => ({ ...entry, profileId })),
      );
    return (
      <section className="welcome">
        {profileList.length > 1 && <ProfileSwitch />}
        <AppMark size={64} />
        <h1>{t('overview.empty.title')}</h1>
        <p>{t('overview.empty.text')}</p>
        <AddButtons />
        <button className="btn btn-quiet" onClick={addSample}>
          {t('overview.empty.sample')}
        </button>
        <p className="muted small">{t('overview.sample.note')}</p>
      </section>
    );
  }

  const shares = sums.byCategory.map((bucket) => ({
    ...bucket,
    share: sums.monthly > 0 ? bucket.monthly / sums.monthly : 0,
  }));
  const barLabel = `${t('overview.byCategory.aria')}: ${shares
    .map((s) => `${t(`category.${s.category}`)} ${fmt.percent(s.share)}`)
    .join(', ')}`;

  return (
    <>
      <PageHead />

      <div className="overview-grid">
        <section className="card hero area-hero" aria-labelledby="hero-label">
          <p className="eyebrow" id="hero-label">{t('overview.monthly')}</p>
          <p className="hero-value">{fmt.money(sums.monthly)}</p>

          <dl className="stats">
            <div className="stat">
              <dt>{t('overview.yearly')}</dt>
              <dd>{fmt.money(sums.yearly)}</dd>
            </div>
            <div className="stat">
              <dt>{t('overview.running')}</dt>
              <dd>{sums.count}</dd>
            </div>
            <div className="stat">
              <dt>{t('overview.deadlines', { days: DEADLINE_HORIZON_DAYS })}</dt>
              <dd>{deadlineCount}</dd>
            </div>
          </dl>

          <h2 className="card-title">{t('overview.byCategory')}</h2>
          {sums.monthly > 0 && (
            <div className="segbar" role="img" aria-label={barLabel}>
              {shares
                .filter((s) => s.monthly > 0)
                .map((s) => (
                  <span
                    key={s.category}
                    className="segbar-part"
                    data-cat={s.category}
                    style={{ flexGrow: s.monthly }}
                    title={`${t(`category.${s.category}`)}: ${fmt.money(s.monthly)} ${t('common.perMonth')} (${fmt.percent(s.share)})`}
                  />
                ))}
            </div>
          )}
          <ul className="legend">
            {shares.map((s) => (
              <li key={s.category}>
                <a className="legend-row" href={pageHref(s.category)}>
                  <span className="swatch" data-cat={s.category} aria-hidden="true" />
                  <span className="legend-name">
                    {t(`category.${s.category}`)}
                    <span className="muted small">{t('overview.count', { count: s.count })}</span>
                  </span>
                  <span className="legend-share muted">{fmt.percent(s.share)}</span>
                  <span className="legend-amount">
                    {fmt.money(s.monthly)} <span className="muted small">{t('common.perMonth')}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className="card area-upcoming" aria-labelledby="upcoming-title">
          <h2 className="card-title" id="upcoming-title">{t('overview.upcoming')}</h2>
          {events.length === 0 ? (
            <div className="empty-note">
              <p>
                {t('overview.upcoming.empty', {
                  deadlineDays: DEADLINE_HORIZON_DAYS,
                  paymentDays: PAYMENT_HORIZON_DAYS,
                })}
              </p>
              <p className="muted small">{t('overview.upcoming.hint')}</p>
            </div>
          ) : (
            <ul className="events">
              {events.map((event) => (
                <EventRow key={`${event.entry.id}-${event.kind}`} event={event} />
              ))}
            </ul>
          )}
        </section>

        {top.length > 0 && (
          <section className="card area-top" aria-labelledby="top-title">
            <h2 className="card-title" id="top-title">{t('overview.top')}</h2>
            <p className="muted small card-note">{t('overview.top.note')}</p>
            <ul className="toplist">
              {top.map(({ entry, monthly }) => (
                <li key={entry.id}>
                  <button className="top-row" onClick={() => openEdit('overview', entry.id)}>
                    <span className="top-name">{entry.name}</span>
                    <span className="top-amount">{fmt.money(monthly)}</span>
                    <span className="top-track" aria-hidden="true">
                      <span
                        className="top-bar"
                        data-cat={entry.category}
                        style={{ width: `${topMax > 0 ? Math.max(2, (monthly / topMax) * 100) : 0}%` }}
                      />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}

function PageHead() {
  const { t } = useStore();
  const { config } = useSync();
  return (
    <header className="page-head">
      <div>
        <h1>{t('overview.title')}</h1>
        <ProfileLabel />
      </div>
      <div className="page-actions">
        {config && (
          <a className="btn btn-add bank-link" href={pageHref('bank')} aria-label={t('nav.bank')}>
            <Landmark size={20} aria-hidden="true" />
          </a>
        )}
        <ProfileSwitch />
        <button className="btn btn-primary btn-add" onClick={() => openNew('overview', 'contract')} aria-label={t('common.add')}>
          <Plus size={20} aria-hidden="true" />
          <span className="btn-add-label">{t('common.add')}</span>
        </button>
      </div>
    </header>
  );
}

function AddButtons() {
  const { t } = useStore();
  return (
    <div className="welcome-actions">
      {CATEGORIES.map((category) => (
        <button key={category} className="btn btn-primary" onClick={() => openNew('overview', category)}>
          <Plus size={18} aria-hidden="true" />
          {t(`list.add.${category}`)}
        </button>
      ))}
    </div>
  );
}

function EventRow({ event }: { event: UpcomingEvent }) {
  const { t, fmt, profile, profileName } = useStore();
  const { entry, kind, date, days } = event;
  const urgent = kind !== 'payment' && days <= SOON_DAYS;
  const Icon = urgent ? AlertTriangle : EVENT_ICON[kind];
  const { day, month } = fmt.dayMonth(date);

  return (
    <li>
      <button className="event-row" onClick={() => openEdit('overview', entry.id)}>
        <span className="event-date" aria-hidden="true">
          <span className="event-day">{day}</span>
          <span className="event-month">{month}</span>
        </span>
        <EntryIcon category={entry.category} type={entry.type} size={36} />
        <span className="event-body">
          <span className="event-name">{entry.name}</span>
          <span className={urgent ? 'event-meta is-urgent' : 'event-meta'}>
            <Icon size={14} aria-hidden="true" />
            <span className="sr-only">{fmt.date(date)}: </span>
            {t(`event.${kind}`)} · {relativeDays(t, days)}
            {profile === ALL_PROFILES && ` · ${profileName(entry)}`}
          </span>
        </span>
        {kind === 'payment' && <span className="event-amount">{fmt.money(entry.amount)}</span>}
      </button>
    </li>
  );
}
