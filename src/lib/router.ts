import { useEffect, useState } from 'react';
import { CATEGORIES, type Category } from '../types';

// Tiny hash router. Hash URLs work on any static host and inside the Android
// WebView, and they make the Android back button close the editor.
//
//   #/overview            #/contract            #/bank            #/settings
//   #/contract/new/contract                     #/overview/edit/<id>

export type Page = 'overview' | Category | 'bank' | 'settings';
export const PAGES: readonly Page[] = ['overview', ...CATEGORIES, 'bank', 'settings'];

export type EditorRoute = { mode: 'new'; category: Category } | { mode: 'edit'; id: string };

export interface Route {
  page: Page;
  editor: EditorRoute | null;
}

function isCategory(value: string | undefined): value is Category {
  return CATEGORIES.includes(value as Category);
}

export function parseHash(hash: string): Route {
  let segments: string[];
  try {
    segments = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    segments = [];
  }
  const page = PAGES.includes(segments[0] as Page) ? (segments[0] as Page) : 'overview';
  let editor: EditorRoute | null = null;
  if (segments[1] === 'new') {
    const fallback: Category = isCategory(page) ? page : 'contract';
    editor = { mode: 'new', category: isCategory(segments[2]) ? segments[2] : fallback };
  } else if (segments[1] === 'edit' && segments[2]) {
    editor = { mode: 'edit', id: segments[2] };
  }
  return { page, editor };
}

/** True while the editor was opened by an in-app action, so closing can simply go back. */
let editorPushed = false;

export function pageHref(page: Page): string {
  return `#/${page}`;
}

export function openNew(page: Page, category: Category): void {
  editorPushed = true;
  window.location.hash = `#/${page}/new/${category}`;
}

export function openEdit(page: Page, id: string): void {
  editorPushed = true;
  window.location.hash = `#/${page}/edit/${encodeURIComponent(id)}`;
}

export function closeEditor(page: Page): void {
  if (editorPushed) {
    editorPushed = false;
    window.history.back();
  } else {
    // Opened from a direct link: there is no in-app history entry to return to.
    window.location.replace(pageHref(page));
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      const next = parseHash(window.location.hash);
      if (!next.editor) editorPushed = false;
      setRoute(next);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
