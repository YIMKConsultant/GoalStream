import { useEffect } from 'react';
import PAGES from '../seo/pages.json';

/**
 * Per-page search and share metadata: the tab title, the description, the
 * canonical URL, robots and the Open Graph / Twitter tags, plus optional
 * JSON-LD. Every page calls useSeo once.
 *
 * The same table (src/seo/pages.json) is written into each route's static
 * HTML at build time (scripts/prerender.mjs), so crawlers that never run
 * JavaScript, and link previews in chat apps, see the same values.
 */

/** The public site's address, for canonical and share URLs. No trailing slash. */
export const SITE_URL = String(import.meta.env.VITE_SITE_URL || 'https://goalstream.pro').replace(/\/+$/, '');
export const SITE_NAME = 'GoalStream';
const DEFAULT_IMAGE = `${SITE_URL}/og-image.jpg`;

export type StaticPage = keyof typeof PAGES;

export interface Seo {
  title: string;
  description: string;
  /** Site path for the canonical URL (no query string). Omit for none. */
  path?: string;
  /** Keep the page out of search results (accounts, searches, gone pages). */
  noindex?: boolean;
  image?: string;
  /** Structured data describing what is on the page — never more than is shown. */
  jsonLd?: object | null;
}

function setMeta(attr: 'name' | 'property', key: string, value: string | null) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (value === null) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.content = value;
}

function setCanonical(href: string | null) {
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (href === null) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('link');
    el.rel = 'canonical';
    document.head.appendChild(el);
  }
  el.href = href;
}

function setJsonLd(data: object | null | undefined) {
  const id = 'page-jsonld';
  let el = document.getElementById(id);
  if (!data) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('script');
    el.id = id;
    el.setAttribute('type', 'application/ld+json');
    document.head.appendChild(el);
  }
  el.textContent = JSON.stringify(data);
}

export function applySeo({ title, description, path, noindex = false, image = DEFAULT_IMAGE, jsonLd }: Seo) {
  const url = path !== undefined ? `${SITE_URL}${path}` : null;
  document.title = title;
  setMeta('name', 'description', description);
  setMeta('name', 'robots', noindex ? 'noindex, follow' : null);
  setCanonical(noindex ? null : url);
  setMeta('property', 'og:title', title);
  setMeta('property', 'og:description', description);
  setMeta('property', 'og:url', url);
  setMeta('property', 'og:image', image);
  setMeta('name', 'twitter:title', title);
  setMeta('name', 'twitter:description', description);
  setMeta('name', 'twitter:image', image);
  setJsonLd(jsonLd);
}

/**
 * Applies `seo` while the page is shown. Pass `null` while the page is still
 * loading what its metadata depends on (the last values stay meanwhile).
 */
export function useSeo(seo: Seo | null) {
  const key = seo ? JSON.stringify(seo) : null;
  useEffect(() => {
    if (seo) applySeo(seo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** A page from the table, at its own path. */
export function usePageSeo(path: StaticPage) {
  const page = PAGES[path] as { title: string; description: string; noindex?: boolean };
  useSeo({ ...page, path });
}

/** A league page's description. Mirrored in scripts/prerender.mjs. */
export const leagueDescription = (l: { name: string; country?: string }) =>
  `${l.name}${l.country ? ` (${l.country})` : ''}: live scores, upcoming fixtures and recent results, updated as they happen on GoalStream.`;

/** Shorten text for a meta description, at a word boundary. */
export function clip(text: string, max = 160): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  return t.slice(0, t.lastIndexOf(' ', max - 1)).replace(/[,;:.\s—–-]+$/, '') + '…';
}
