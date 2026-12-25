import * as settings from './settingsStore.js';

/**
 * Football headlines for the News page (website and app), pulled from public
 * RSS feeds — the fixtures API carries no news.
 *
 * The feeds are a setting (NEWS_FEEDS, see settingsStore.ts). They are fetched
 * together, merged newest first and kept in memory for CACHE_MS, so however
 * many people open the page, each feed is asked at most once per window. A
 * feed that fails keeps its last good items; the page never empties because
 * one source is down.
 *
 * Stories open inside GoalStream (website /news/:id, the app's story page):
 * each item carries the headline, a large picture and a short excerpt
 * (`body`) — the opening paragraphs of the story page, or the feed's own text
 * when the page cannot be read — plus `url`, which the story page offers as
 * "Read the original article".
 */

export interface NewsItem {
  id: string;
  title: string;
  summary: string;
  /** The opening paragraphs of the story (from its page, else the feed), separated by a blank line. */
  body: string;
  url: string;
  image: string | null;
  source: string;
  publishedAt: string | null;
}

const CACHE_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const MAX_ITEMS = 150;
const MAX_PER_SOURCE = 40;   // so one busy feed cannot crowd out the rest
const SUMMARY_CHARS = 280;
const BODY_CHARS = 4000;
/** The excerpt taken from a story's page: its opening paragraphs, up to about this long. */
const EXCERPT_CHARS = 1500;

export const feedUrls = () =>
  settings.get('NEWS_FEEDS').split(/[\s,]+/).map((u) => u.trim()).filter((u) => /^https?:\/\//i.test(u));

// ── RSS / Atom parsing ─────────────────────────────────────────────────────
// The feeds we read are plain RSS 2.0 (or Atom); a few regexes cover them
// without pulling in an XML library.

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const unCdata = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');

/** Text of the first <tag>…</tag> (namespaced tags allowed), entities decoded. */
function tagText(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? decodeEntities(unCdata(m[1])).trim() : '';
}

/** An attribute of the first <tag …> that has it. */
function tagAttr(xml: string, tag: string, attr: string): string {
  const re = new RegExp(`<${tag}\\s[^>]*?\\b${attr}\\s*=\\s*["']([^"']+)["']`, 'i');
  const m = xml.match(re);
  return m ? decodeEntities(m[1]).trim() : '';
}

/** HTML → plain text, one line, cut at a word boundary. */
export function plainText(html: string, max = SUMMARY_CHARS): string {
  const text = decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 40))}…`;
}

/**
 * HTML → plain paragraphs (a blank line between them), links reduced to their text.
 * Feed footers that only point back to the source site are dropped.
 */
export function paragraphs(html: string, max = BODY_CHARS): string {
  const text = decodeEntities(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<\/(p|div|li|h[1-6]|blockquote|ul|ol)>|<br\s*\/?>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  );
  const paras = text
    .split(/\n+/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l && l !== '•' && !/^(continue reading|read more|read the full|full story)\b/i.test(l));
  let out = '';
  for (const p of paras) {
    if (out.length + p.length > max) break;
    out += (out ? '\n\n' : '') + p;
  }
  return out;
}

const httpUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : '');

/** The widest of an item's <media:content> / <media:thumbnail> pictures (feeds often list 140px first). */
function widestMedia(item: string): string {
  let best = '';
  let bestWidth = -1;
  for (const tag of item.match(/<media:(?:content|thumbnail)\s[^>]*>/gi) ?? []) {
    const url = tag.match(/\burl\s*=\s*["']([^"']+)["']/i)?.[1];
    const width = Number(tag.match(/\bwidth\s*=\s*["']?(\d+)/i)?.[1] ?? 0);
    if (url && width > bestWidth) { best = url; bestWidth = width; }
  }
  return best;
}

function imageOf(item: string, rawSummary: string): string | null {
  const candidates = [
    widestMedia(item),
    /type\s*=\s*["']image\//i.test(item.match(/<enclosure\s[^>]*>/i)?.[0] ?? '') ? tagAttr(item, 'enclosure', 'url') : '',
    rawSummary.match(/<img\s[^>]*?src\s*=\s*["']([^"']+)["']/i)?.[1] ?? '',
  ];
  const url = candidates.map((c) => httpUrl(decodeEntities(c))).find(Boolean);
  return url ? largerImage(url) : null;
}

const toIso = (d: string) => {
  const t = Date.parse(d);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};

/** A short stable id, so the clients can key list items. */
function idOf(url: string): string {
  let h = 2166136261;
  for (let i = 0; i < url.length; i++) h = Math.imul(h ^ url.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

// Channel titles are often just "Football" or a host name; well-known sites get their proper name.
const KNOWN_SOURCES: [RegExp, string][] = [
  [/(^|\.)bbc\.co\.uk$|(^|\.)bbci\.co\.uk$/, 'BBC Sport'],
  [/(^|\.)theguardian\.com$/, 'The Guardian'],
  [/(^|\.)espn\.com$/, 'ESPN'],
  [/(^|\.)skysports\.com$/, 'Sky Sports'],
];

/** "BBC Sport - Football" → "BBC Sport"; falls back to the feed's host name. */
function sourceName(xml: string, feedUrl: string): string {
  let host = '';
  try { host = new URL(feedUrl).hostname; } catch { /* not a URL */ }
  const known = KNOWN_SOURCES.find(([re]) => re.test(host));
  if (known) return known[1];
  const channel = xml.match(/<(channel|feed)[\s>][\s\S]*?<(item|entry)[\s>]/i)?.[0] ?? xml;
  const title = tagText(channel, 'title').split(/\s[-|–—]\s/)[0].trim();
  if (title && !/^www\.|\.(com|net|org|co\.uk)$/i.test(title)) return title;
  return host.replace(/^(www|feeds?)\./, '') || 'News';
}

/**
 * Feed thumbnails are often 140–240px wide; ask the known image CDNs for a
 * sharp, full-width one. (The Guardian's image URLs are signed, so theirs are
 * upgraded from the story page instead — see guardianImage.)
 */
function largerImage(url: string): string {
  return url
    .replace(/^(https:\/\/ichef\.bbci\.co\.uk\/[a-z]+\/[a-z]+\/)\d+\//i, '$11536/')
    .replace(/^(https:\/\/e\d\.365dm\.com\/\d+\/\d+\/)\d+x\d+\//i, '$11920x1080/');
}

export function parseFeed(xml: string, feedUrl: string): NewsItem[] {
  const source = sourceName(xml, feedUrl);
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  const items: NewsItem[] = [];
  for (const block of blocks) {
    const title = plainText(tagText(block, 'title'), 300);
    // RSS: <link>url</link>; Atom: <link href="url" />.
    const url = httpUrl(tagText(block, 'link') || tagAttr(block, 'link', 'href') || tagText(block, 'guid'));
    if (!title || !url) continue;
    const rawSummary = unCdata(block.match(/<(description|summary|content)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/i)?.[2] ?? '');
    items.push({
      id: idOf(url),
      title,
      summary: plainText(decodeEntities(rawSummary)),
      body: paragraphs(decodeEntities(rawSummary)),
      url,
      image: imageOf(block, decodeEntities(rawSummary)),
      source,
      publishedAt: toIso(tagText(block, 'pubDate') || tagText(block, 'published') || tagText(block, 'updated') || tagText(block, 'dc:date')),
    });
  }
  return items;
}

/** Feeds merged newest first, one entry per link and per headline. */
export function mergeFeeds(lists: NewsItem[][], max = MAX_ITEMS, perSource = MAX_PER_SOURCE): NewsItem[] {
  const seen = new Set<string>();
  const merged: NewsItem[] = [];
  const all = lists.map((l) => l.slice(0, perSource)).flat().sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
  for (const item of all) {
    const key = item.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (seen.has(item.id) || seen.has(key)) continue;
    seen.add(item.id); seen.add(key);
    merged.push(item);
    if (merged.length >= max) break;
  }
  return merged;
}

// ── Fetching and the cache ─────────────────────────────────────────────────

const lastGood = new Map<string, NewsItem[]>();   // per feed URL
let cache: { at: number; feeds: string; items: NewsItem[] } | null = null;
let inFlight: Promise<NewsItem[]> | null = null;

async function fetchFeed(url: string): Promise<NewsItem[]> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'GoalStream/1.0 (+news reader)', Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const items = parseFeed(await res.text(), url);
    if (items.length) lastGood.set(url, items);
    return items.length ? items : lastGood.get(url) ?? [];
  } catch (err) {
    console.warn(`[News] ${url}: ${err instanceof Error ? err.message : err}`);
    return lastGood.get(url) ?? [];
  }
}

// ── Story pages: a longer excerpt and a sharper picture ────────────────────
// Feeds carry a sentence or two and, often, a small picture (ESPN sends none).
// Each story's page is read once for its opening paragraphs and its best
// picture, and remembered while the story is in a feed — a failed read is
// retried after an hour — so a refresh only fetches pages it has not seen.
// The first refresh waits a few seconds for pages, then serves what it has;
// the rest fill in behind it and appear on the next request.

const PAGE_RETRY_MS = 60 * 60 * 1000;
const PAGE_CONCURRENCY = 6;
const PAGE_WAIT_MS = 5000;
const MIN_PARAGRAPH = 60;

interface PageDetails { image: string | null; excerpt: string; ok: boolean; at: number }
const pages = new Map<string, PageDetails>();
const reading = new Map<string, Promise<PageDetails>>();

/** The share-preview image named in a page's <meta> tags, if any. */
export function previewImage(html: string): string | null {
  for (const tag of html.match(/<meta\s[^>]*>/gi) ?? []) {
    const name = /\b(?:property|name)\s*=\s*["'](og:image(?::url|:secure_url)?|twitter:image(?::src)?)["']/i.test(tag);
    const content = tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1];
    if (name && content) {
      const url = httpUrl(decodeEntities(content.trim()));
      if (url) return url;
    }
  }
  return null;
}

/**
 * The Guardian signs its image URLs, so a bigger size cannot be asked for —
 * but the story page lists the same picture at many sizes. The widest plain
 * one (no crop, no logo overlay, at most 2000px) is taken.
 */
export function guardianImage(html: string, feedImage: string): string | null {
  const base = feedImage.split('?')[0];
  if (!/^https:\/\/i\.guim\.co\.uk\//i.test(base)) return null;
  let best: string | null = null;
  let bestWidth = 0;
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const m of html.matchAll(new RegExp(`${escaped}\\?[^"'\\s<>]+`, 'g'))) {
    const url = decodeEntities(m[0]);
    if (!/[?&]fit=max\b/.test(url) || /overlay|[?&]s=none\b/.test(url) || !/[?&]s=[0-9a-f]{16,}/.test(url)) continue;
    const width = Number(url.match(/[?&]width=(\d+)/)?.[1] ?? 0);
    if (width > bestWidth && width <= 2000) { best = url; bestWidth = width; }
  }
  return best;
}

const NOT_STORY_TEXT = /^(sign up|subscribe|follow |download |get the |watch |listen |read more|read the full|continue reading|click here|related|share this|copyright|©|advertisement|photograph:|image:|getty images)/i;
const NOT_STORY_CLASS = /related|promo|link-text|caption|byline|newsletter|teaser|footer|social|share|disclaimer/i;

/**
 * The opening paragraphs of a story page, plain text with a blank line between
 * them, up to about `max` characters. Only <p> text inside the page's <article>
 * (when it has one) counts; captions, promos, related-story links and one-line
 * scraps are skipped.
 */
export function articleExcerpt(html: string, max = EXCERPT_CHARS): string {
  let h = html.replace(/<(script|style|noscript|svg|template|figure|aside|nav|header|footer|form|button)\b[\s\S]*?<\/\1>/gi, ' ');
  h = h.match(/<article[\s>][\s\S]*<\/article>/i)?.[0] ?? h;
  const paras: string[] = [];
  for (const m of h.matchAll(/<p(\s[^>]*)?>([\s\S]*?)<\/p>/gi)) {
    if (NOT_STORY_CLASS.test(m[1]?.match(/\bclass\s*=\s*["']([^"']*)["']/i)?.[1] ?? '')) continue;
    const text = decodeEntities(m[2].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
    if (text.length < MIN_PARAGRAPH || NOT_STORY_TEXT.test(text) || !/[.!?"'”’)]$/.test(text) || paras.includes(text)) continue;
    paras.push(text);
  }
  let out = '';
  for (const p of paras) {
    if (out && out.length + p.length > max) break;
    out += (out ? '\n\n' : '') + p;
  }
  return out;
}

async function readPage(url: string, feedImage: string | null): Promise<PageDetails> {
  let details: PageDetails = { image: null, excerpt: '', ok: false, at: Date.now() };
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GoalStream/1.0; +news reader)', Accept: 'text/html' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (res.ok) {
      const html = await res.text();
      details = {
        image: (feedImage && guardianImage(html, feedImage)) || (feedImage ? null : previewImage(html)),
        excerpt: articleExcerpt(html),
        ok: true,
        at: Date.now(),
      };
    }
  } catch {
    // Unreachable page: the story keeps its feed text and picture.
  }
  pages.set(url, details);
  return details;
}

/** Puts what a story's page gave onto its item: a better picture, a longer text. */
function applyPage(item: NewsItem, page: PageDetails) {
  if (page.image) item.image = page.image;
  if (page.excerpt.length > item.body.length) item.body = page.excerpt;
  if (!item.summary && item.body) item.summary = plainText(item.body);
}

/** Fills items from pages already read; reads the rest, a few at a time. Resolves when all are done. */
function readPages(items: NewsItem[]): Promise<void> {
  const queue: NewsItem[] = [];
  for (const n of items) {
    const known = pages.get(n.url);
    if (known) applyPage(n, known);
    if (!known || (!known.ok && Date.now() - known.at > PAGE_RETRY_MS)) queue.push(n);
  }
  const worker = async () => {
    for (let n = queue.shift(); n; n = queue.shift()) {
      const url = n.url;
      let read = reading.get(url);
      if (!read) {
        read = readPage(url, n.image).finally(() => reading.delete(url));
        reading.set(url, read);
      }
      applyPage(n, await read);
    }
  };
  return Promise.all(Array.from({ length: PAGE_CONCURRENCY }, worker)).then(() => {});
}

async function refresh(urls: string[]): Promise<NewsItem[]> {
  const items = mergeFeeds(await Promise.all(urls.map(fetchFeed))).map((n) => ({ ...n }));
  // Forget stories that have left every feed.
  const live = new Set(items.map((n) => n.url));
  for (const url of pages.keys()) if (!live.has(url)) pages.delete(url);
  // Items are filled in place, so pages read after this returns still reach the cache.
  await Promise.race([readPages(items), new Promise((r) => setTimeout(r, PAGE_WAIT_MS))]);
  cache = { at: Date.now(), feeds: urls.join(' '), items };
  return items;
}

/** The merged headlines, from memory when fresh. Never throws. */
export async function getNews(): Promise<NewsItem[]> {
  const urls = feedUrls();
  const fresh = cache && cache.feeds === urls.join(' ') && Date.now() - cache.at < CACHE_MS;
  if (fresh) return cache!.items;
  // One refresh at a time; everyone asking meanwhile waits for the same one.
  inFlight ??= refresh(urls).finally(() => { inFlight = null; });
  return inFlight;
}
