/**
 * Runs after `vite build` (npm run build). Writes, into dist/:
 *
 *   index.html, live.html, leagues.html, …   one per page in src/seo/pages.json
 *   league/<id>.html                          one per competition in the feed
 *   spa.html                                  the app with no page metadata — the
 *                                             fallback for /match/* and /news/*
 *   404.html                                  served with status 404
 *   sitemap.xml                               every indexable page
 *
 * Each page's HTML carries its own title, description, canonical URL,
 * robots and share tags, so crawlers that never run JavaScript and link
 * previews in chat apps get the right values. The app itself is unchanged:
 * every file loads the same bundle, which keeps the tags current
 * (src/lib/seo.ts). The server maps addresses to these files — see
 * deploy/Caddyfile.
 *
 * Competitions come from the API (VITE_API_URL). If it cannot be reached,
 * the build still succeeds with the fixed pages only, and says so.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// deploy/update.sh builds into dist.new/ first (GOALSTREAM_DIST_OUT), then swaps it in.
const dist = path.resolve(root, process.env.GOALSTREAM_DIST_OUT || 'dist');
const env = loadEnv('production', root, '');
const SITE = (env.VITE_SITE_URL || 'https://goalstream.pro').replace(/\/+$/, '');
const API = (env.VITE_API_URL || '').replace(/\/+$/, '');
const pages = JSON.parse(await readFile(path.join(root, 'src/seo/pages.json'), 'utf8'));
const template = await readFile(path.join(dist, 'index.html'), 'utf8');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Mirrors leagueDescription() in src/lib/seo.ts. */
const leagueDescription = (l) =>
  `${l.name}${l.country ? ` (${l.country})` : ''}: live scores, upcoming fixtures and recent results, updated as they happen on GoalStream.`;

function setTag(html, pattern, replacement) {
  if (!pattern.test(html)) throw new Error(`prerender: index.html no longer has ${pattern}`);
  return html.replace(pattern, replacement);
}

function render({ title, description, urlPath, noindex = false, jsonLd = null }) {
  const t = esc(title);
  const d = esc(description);
  let html = template.replaceAll('https://goalstream.pro', SITE);
  html = setTag(html, /<title>[^<]*<\/title>/, `<title>${t}</title>`);
  html = setTag(html, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${d}" />`);
  html = setTag(html, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${t}" />`);
  html = setTag(html, /<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${d}" />`);
  html = setTag(html, /<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${t}" />`);
  html = setTag(html, /<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${d}" />`);
  const extra = [];
  if (noindex) extra.push('<meta name="robots" content="noindex, follow" />');
  if (urlPath !== undefined && !noindex) {
    extra.push(`<link rel="canonical" href="${SITE}${urlPath}" />`);
    extra.push(`<meta property="og:url" content="${SITE}${urlPath}" />`);
  }
  if (jsonLd) extra.push(`<script type="application/ld+json" id="page-jsonld">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`);
  return html.replace('</head>', `    ${extra.join('\n    ')}\n  </head>`);
}

async function write(file, html) {
  const out = path.join(dist, file);
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, html);
}

async function fetchLeagues() {
  if (!API) return [];
  try {
    const res = await fetch(`${API}/api/leagues`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = await res.json();
    return Array.isArray(list) ? list.filter((l) => l && typeof l.id === 'string' && /^[a-z0-9-]+$/i.test(l.id)) : [];
  } catch (err) {
    console.warn(`[prerender] competitions not loaded from ${API} (${err.message}) — fixed pages only`);
    return [];
  }
}

const today = new Date().toISOString().slice(0, 10);
const sitemap = [];

// The fallback for match and story pages: their tags are set in the browser.
await write('spa.html', template.replaceAll('https://goalstream.pro', SITE));

for (const [urlPath, page] of Object.entries(pages)) {
  const file = urlPath === '/' ? 'index.html' : `${urlPath.slice(1)}.html`;
  await write(file, render({ ...page, urlPath }));
  if (!page.noindex) sitemap.push({ loc: `${SITE}${urlPath}`, priority: urlPath === '/' ? '1.0' : '0.8', changefreq: 'hourly' });
}

const leagues = await fetchLeagues();
for (const l of leagues) {
  const urlPath = `/league/${l.id}`;
  await write(`league/${l.id}.html`, render({
    title: `${l.name} Fixtures, Results & Live Scores — GoalStream`,
    description: leagueDescription(l),
    urlPath,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Leagues', item: `${SITE}/leagues` },
        { '@type': 'ListItem', position: 2, name: l.name, item: `${SITE}${urlPath}` },
      ],
    },
  }));
  // Only competitions with fixtures: an empty one is a thin page.
  if (l.totalMatches > 0) sitemap.push({ loc: `${SITE}${urlPath}`, priority: '0.6', changefreq: 'daily' });
}

await write('404.html', render({
  title: 'Page not found — GoalStream',
  description: 'This page does not exist on GoalStream.',
  noindex: true,
}));

// A new service worker per build (public/sw.js → BUILD), so visitors are offered the new version.
{
  const swPath = path.join(dist, 'sw.js');
  const sw = await readFile(swPath, 'utf8');
  const build = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  await writeFile(swPath, sw.replace("'__BUILD__'", `'${build}'`));
}

await write('sitemap.xml', [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...sitemap.map((u) => `  <url><loc>${esc(u.loc)}</loc><lastmod>${today}</lastmod><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`),
  '</urlset>',
  '',
].join('\n'));

console.log(`[prerender] ${Object.keys(pages).length} pages, ${leagues.length} competitions, sitemap: ${sitemap.length} URLs (${SITE})`);
