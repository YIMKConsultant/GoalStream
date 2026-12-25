import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleExcerpt, decodeEntities, guardianImage, mergeFeeds, paragraphs, parseFeed, plainText, previewImage } from './news.js';

// `npm test` — RSS parsing and merging, no network.

const RSS = `<?xml version="1.0"?>
<rss xmlns:media="http://search.yahoo.com/mrss/"><channel>
  <title>Some Feed - Football</title>
  <item>
    <title><![CDATA[Arsenal &amp; Chelsea draw]]></title>
    <description><![CDATA[<p>A <b>late</b> goal &#8211; again.</p>]]></description>
    <link>https://www.bbc.co.uk/sport/football/1</link>
    <pubDate>Fri, 02 Oct 2026 18:00:00 GMT</pubDate>
    <media:thumbnail width="240" height="135" url="https://ichef.bbci.co.uk/a.jpg"/>
  </item>
  <item>
    <title>No link, skipped</title>
  </item>
</channel></rss>`;

const ATOM = `<feed><title>Some Blog</title>
  <entry><title>Atom story</title><link href="https://blog.example/x"/><updated>2026-10-03T08:00:00Z</updated>
  <summary>&lt;img src="https://blog.example/i.png"&gt; Text</summary></entry>
</feed>`;

test('parses RSS items: CDATA, entities, thumbnail, date, source', () => {
  const [item, ...rest] = parseFeed(RSS, 'https://feeds.bbci.co.uk/sport/football/rss.xml');
  assert.equal(rest.length, 0);
  assert.equal(item.title, 'Arsenal & Chelsea draw');
  assert.equal(item.summary, 'A late goal – again.');
  assert.equal(item.url, 'https://www.bbc.co.uk/sport/football/1');
  assert.equal(item.image, 'https://ichef.bbci.co.uk/a.jpg');  // not a resizable path: kept as is
  assert.equal(item.source, 'BBC Sport');  // known host wins over the channel title
  assert.equal(item.publishedAt, '2026-10-02T18:00:00.000Z');
});

test('parses Atom entries, taking the image from the summary', () => {
  const [item] = parseFeed(ATOM, 'https://blog.example/feed');
  assert.equal(item.url, 'https://blog.example/x');
  assert.equal(item.image, 'https://blog.example/i.png');
  assert.equal(item.source, 'Some Blog');
});

test('merges newest first and drops repeated links and headlines', () => {
  const a = parseFeed(RSS, 'https://a');
  const b = parseFeed(ATOM, 'https://b');
  const dup = [{ ...a[0], id: 'other', url: 'https://elsewhere/1', title: 'ARSENAL & Chelsea draw!' }];
  const merged = mergeFeeds([a, b, dup, a]);
  assert.deepEqual(merged.map((n) => n.title), ['Atom story', 'Arsenal & Chelsea draw']);
});

test('known sites get their proper name; the widest picture is taken and BBC / Sky ones enlarged', () => {
  const xml = `<rss><channel><title>Football | The Guardian</title><item><title>T</title><link>https://www.theguardian.com/a</link>
    <media:content width="140" url="https://i.guim.co.uk/img/x.jpg?width=140&amp;quality=85"/>
    <media:content width="700" url="https://i.guim.co.uk/img/x.jpg?width=700&amp;quality=85"/>
    <media:content width="460" url="https://i.guim.co.uk/img/x.jpg?width=460&amp;quality=85"/></item></channel></rss>`;
  const [item] = parseFeed(xml, 'https://www.theguardian.com/football/rss');
  assert.equal(item.source, 'The Guardian');
  assert.equal(item.image, 'https://i.guim.co.uk/img/x.jpg?width=700&quality=85');  // signed: never rewritten
  const bbc = parseFeed(RSS.replace('https://ichef.bbci.co.uk/a.jpg', 'https://ichef.bbci.co.uk/ace/standard/240/cps/a.jpg'), 'https://x.example/rss');
  assert.equal(bbc[0].image, 'https://ichef.bbci.co.uk/ace/standard/1536/cps/a.jpg');
  assert.equal(bbc[0].source, 'Some Feed');
  const sky = parseFeed(RSS.replace(/<media:thumbnail[^>]*>/, '<enclosure type="image/jpg" url="https://e0.365dm.com/26/10/768x432/a.jpg?1"/>'), 'https://x.example/rss');
  assert.equal(sky[0].image, 'https://e0.365dm.com/26/10/1920x1080/a.jpg?1');
});

test('a Guardian picture is upgraded to the widest plain size its story page lists', () => {
  const base = 'https://i.guim.co.uk/img/media/abc/0_0_100_80/master/100.jpg';
  const html = `<img srcset="${base}?width=620&amp;dpr=2&amp;s=none&amp;crop=none 1240w, ${base}?width=1200&amp;quality=85&amp;auto=format&amp;fit=max&amp;s=0123456789abcdef0123 1200w, ${base}?width=1920&amp;quality=85&amp;auto=format&amp;fit=max&amp;s=fedcba9876543210fedc 1920w">
    <meta property="og:image" content="${base}?width=1200&amp;height=630&amp;fit=crop&amp;overlay-align=bottom&amp;s=aaaaaaaaaaaaaaaaaaaa">`;
  assert.equal(guardianImage(html, `${base}?width=700&quality=85&s=1`), `${base}?width=1920&quality=85&auto=format&fit=max&s=fedcba9876543210fedc`);
  assert.equal(guardianImage(html, 'https://ichef.bbci.co.uk/x.jpg'), null);
});

test('caps each source so one feed cannot fill the page', () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ ...parseFeed(RSS, 'https://a')[0], id: `a${i}`, title: `A ${i}` }));
  const merged = mergeFeeds([many, parseFeed(ATOM, 'https://b')], 100, 3);
  assert.equal(merged.length, 4);
});

test('plain text helpers', () => {
  assert.equal(decodeEntities('&lt;a&gt; &#x27;x&#39; &bogus;'), "<a> 'x' &bogus;");
  const long = plainText('word '.repeat(100), 50);
  assert.ok(long.length <= 51 && long.endsWith('…'));
});

test('story body keeps paragraphs and list items, drops links back to the source', () => {
  const html = '<ul><li><p>Latest news</p></li><li><p>Share <a href="mailto:x@y">via email</a></p></li></ul><p>Kane scored <strong>twice</strong>.</p><p><a href="https://x">Continue reading...</a></p>';
  assert.equal(paragraphs(html), '• Latest news\n\n• Share via email\n\nKane scored twice.');
});

test('a story without a feed picture takes its page share image', () => {
  assert.equal(previewImage('<head><meta property="og:image" content="https://cdn.example/a.jpg?x=1&amp;y=2"/></head>'), 'https://cdn.example/a.jpg?x=1&y=2');
  assert.equal(previewImage('<meta name="twitter:image" content="https://cdn.example/t.jpg">'), 'https://cdn.example/t.jpg');
  assert.equal(previewImage('<meta property="og:title" content="https://not-an-image">'), null);
});

test('a story page gives its opening paragraphs, without captions, promos or scraps', () => {
  const long = (w: string) => `${w} `.repeat(15).trim();
  const html = `<html><body><nav><p>${long('Menu')}.</p></nav>
    <article>
      <figure><img src="x"><figcaption><p>${long('Caption')}.</p></figcaption></figure>
      <p class="byline">${long('By someone')}.</p>
      <p>${long('First')} &amp; more.</p>
      <p>Too short.</p>
      <p>${long('Second')} <a href="/x">linked</a>.</p>
      <p class="related-stories__link-text">${long('Related')}.</p>
      <p>Sign up to our newsletter ${long('now')}.</p>
      <p>${long('No ending punctuation')}</p>
      <p>${long('Third')}.</p>
    </article>
    <aside><p>${long('Sidebar')}.</p></aside></body></html>`;
  assert.equal(articleExcerpt(html), `${long('First')} & more.

${long('Second')} linked.

${long('Third')}.`);
  // Stops at the length limit, but always keeps the first paragraph.
  assert.equal(articleExcerpt(html, 100), `${long('First')} & more.`);
  assert.equal(articleExcerpt('<p>nothing much</p>'), '');
});
