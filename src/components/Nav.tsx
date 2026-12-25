import { Landmark, LayoutDashboard, Settings, type LucideIcon } from 'lucide-react';
import { CATEGORY_ICON } from '../data/catalog';
import { PAGES, pageHref, type Page } from '../lib/router';
import { useStore } from '../state/store';
import { AppMark } from './AppMark';

const PAGE_ICON: Record<Page, LucideIcon> = {
  overview: LayoutDashboard,
  ...CATEGORY_ICON,
  bank: Landmark,
  settings: Settings,
};

export function Nav({ page }: { page: Page }) {
  const { t } = useStore();
  const label = (p: Page) =>
    p === 'overview' || p === 'settings' || p === 'bank' ? t(`nav.${p}`) : t(`category.${p}`);
  const shortLabel = (p: Page) => (p === 'overview' || p === 'settings' || p === 'bank' ? label(p) : t(`nav.short.${p}`));

  return (
    <nav className="nav" aria-label={t('nav.main')}>
      <a className="nav-brand" href={pageHref('overview')}>
        <AppMark size={28} />
        <span>{t('app.name')}</span>
      </a>
      <ul className="nav-list">
        {PAGES.map((p) => {
          const Icon = PAGE_ICON[p];
          return (
            <li key={p} className={p === 'bank' ? 'nav-wide' : undefined}>
              <a className="nav-item" href={pageHref(p)} aria-current={p === page ? 'page' : undefined}>
                <Icon size={22} strokeWidth={p === page ? 2.3 : 1.8} aria-hidden="true" />
                {shortLabel(p) === label(p) ? (
                  <span>{label(p)}</span>
                ) : (
                  <>
                    <span className="nav-label-short">{shortLabel(p)}</span>
                    <span className="nav-label-full">{label(p)}</span>
                  </>
                )}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
