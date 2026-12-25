"""Builds launch-evidence/report.html from items.py, the screenshots and the logs.
Then: node pdf.mjs → GoalStream_Launch_Evidence_Report.pdf"""
import base64, html, json, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from items import SECTIONS
from updates_2026_11_11 import UPDATES, FIXES, SCAN, EXTRA, RETEST, PATH_TO_GO

# Rows that cite report section numbers.
UPDATES = dict(UPDATES)
UPDATES.setdefault('HND-05', ('D', 'Section 4 of this report.'))
UPDATES.setdefault('HND-12', ('D', 'Section 6 of this report (release 1.1.0).'))
CHANGED = set()
_sections = []
for code, name, rows in SECTIONS:
    new = []
    for r in rows:
        if r[0] in UPDATES:
            st, ev = UPDATES[r[0]]
            if (st, ev) != (r[3], r[4]) and r[0] not in ('HND-05', 'HND-12'):
                CHANGED.add(r[0])
            r = (r[0], r[1], r[2], st, ev)
        new.append(r)
    _sections.append((code, name, new))
SECTIONS = _sections
REVIEW = '11 November 2026'

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
HERE = os.path.dirname(os.path.abspath(__file__))
LOGO = base64.b64encode(open(os.path.join(HERE, 'assets', 'goalstream-logo.png'), 'rb').read()).decode()
DOC_VERSION, DOC_DATE = '1.0', '11 November 2026'
# Section titles as printed; page numbers come from toc_pages.json, written by build_pdf.py.
TOC = [
 ('1', 'Summary and path to GO'), ('2', 'Decision needed before anything else'),
 ('3', 'Penetration test and production verification'), ('4', 'Architecture'),
 ('5', 'Failed and open items'), ('6', 'What was changed in this release'),
 ('7', 'Mandatory launch gates'), ('8', 'Full checklist with status and evidence'),
 ('9', 'Screenshots'), ('10', 'Test logs'), ('11', 'Final launch sign-off')]
try:
    TOC_PAGES = json.load(open(os.path.join(HERE, 'toc_pages.json'), encoding='utf-8'))
except (OSError, ValueError):
    TOC_PAGES = {}
E = html.escape
STATUS = {'D': ('Done', 'done'), 'R': ('Ready', 'ready'), 'F': ('Fail', 'fail'), 'O': ('Open', 'open'), 'N': ('N/A', 'na')}
KEYS = 'DRFON'
PRIO = {'C': 'Critical', 'H': 'High', 'M': 'Medium'}

def log(name, lines=None, start=None):
    p = os.path.join(ROOT, 'logs', name)
    t = open(p, encoding='utf-8', errors='replace').read()
    t = re.sub(r'\x1b\[[0-9;]*m', '', t)
    if start:
        i = t.find(start); t = t[i:] if i >= 0 else t
    if lines:
        t = '\n'.join(t.splitlines()[:lines])
    return f'<pre class="log">{E(t.strip())}</pre>'

def link_evidence(s):
    s = E(s)
    s = re.sub(r'(?<![A-Za-z])S: ((?:web|android|live)-[\w…\-]+)', r'<b>S:</b> \1', s)
    s = re.sub(r'(?<![A-Za-z])L: ([\w\-\.]+)', r'<b>L:</b> \1', s)
    s = re.sub(r'\b(F-0[1-5])\b', r'<b class="fx">\1</b>', s)
    s = re.sub(r'&lt;code&gt;(.*?)&lt;/code&gt;', r'<code>\1</code>', s)
    return s

all_rows = [r for _, _, rows in SECTIONS for r in rows]
count = lambda pred: sum(1 for r in all_rows if pred(r))
crit = [r for r in all_rows if r[1] == 'C']

# ── Summary table per section
summary = ''.join(
    f'<tr><td>{code}</td><td>{E(name)}</td><td class="n">{len(rows)}</td><td class="n">{sum(r[1]=="C" for r in rows)}</td>'
    + ''.join(f'<td class="n s-{STATUS[k][1]}">{sum(r[3]==k for r in rows) or ""}</td>' for k in KEYS) + '</tr>'
    for code, name, rows in SECTIONS)
totals = ''.join(f'<td class="n"><b>{count(lambda r, k=k: r[3]==k)}</b></td>' for k in KEYS)

# ── Owner actions: every Open item, Critical first
order = {'C': 0, 'H': 1, 'M': 2}
open_items = sorted([r for r in all_rows if r[3] in 'FO'], key=lambda r: (r[3] != 'F', order[r[1]], r[0]))
owner_rows = ''.join(f'<tr><td class="id">{r[0]}</td><td><span class="p p-{r[1]}">{PRIO[r[1]]}</span></td><td><span class="st st-{STATUS[r[3]][1]}">{STATUS[r[3]][0]}</span></td><td>{E(r[2])}</td><td>{link_evidence(r[4])}</td></tr>' for r in open_items)

# ── Full checklist
sections_html = ''
for code, name, rows in SECTIONS:
    body = ''.join(
        f'<tr><td class="id">{r[0]}</td><td><span class="p p-{r[1]}">{PRIO[r[1]]}</span></td><td>{E(r[2])}</td>'
        f'<td><span class="st st-{STATUS[r[3]][1]}">{STATUS[r[3]][0]}</span></td><td class="ev">{link_evidence(r[4])}</td></tr>'
        for r in rows)
    sections_html += f'''<section class="chk"><h3>{code} — {E(name)} <small>{len(rows)} items · {sum(r[1]=="C" for r in rows)} critical</small></h3>
<table class="items"><thead><tr><th>ID</th><th>Priority</th><th>Checklist item</th><th>Status</th><th>Evidence / what was done</th></tr></thead><tbody>{body}</tbody></table></section>'''

# ── Screenshots
WEB = [
 ('web-01-home-mobile', 'Home at 390 px (mobile)', 'WEB-01, WEB-14'),
 ('web-02-home-desktop', 'Home at 1440 px', 'WEB-01, UAT-04'),
 ('web-03-footer-legal-links-credit', 'Footer with all policy links (the developer credit shown here was removed on 30 Oct, as the owner asked)', 'WEB-19'),
 ('web-04-privacy', 'Privacy Policy', 'LEG-01, LEG-02, PRIV-01/02'),
 ('web-04b-privacy-mobile', 'Privacy Policy on a phone (390 px) — every section as points', 'LEG-01, WEB-14'),
 ('web-05-terms', 'Terms of Use', 'LEG-03'),
 ('web-06-cookies', 'Cookie Policy — every storage item', 'LEG-04, WEB-18'),
 ('web-07-copyright', 'Copyright & takedown', 'LEG-05, RIGHT-07'),
 ('web-08-disclaimer', 'Disclaimer & data sources', 'LEG-06, LEG-09'),
 ('web-09-contact', 'Contact with reply times', 'LEG-08'),
 ('web-10-about', 'About', 'LEG-06'),
 ('web-11-delete-account-public', 'Public account-deletion page (signed out)', 'LEG-07, GP-11'),
 ('web-12-signup-terms-notice', 'Sign-up: 16+, Terms and Privacy notice', 'LEG-03, PRIV-10'),
 ('web-13-404', 'Custom 404 (real 404 status)', 'WEB-12, SEO-09'),
 ('web-14-offline-page', 'Offline fallback page', 'PWA-03'),
 ('web-15-get-the-app', 'Get the app (Play button appears when the listing is live)', 'SEO-17, LCH-11'),
 ('web-16-home-320px', 'Home at 320 px — no horizontal scroll', 'WEB-14'),
 ('web-17-skip-link-focused', 'First Tab stop: "Skip to content"', 'A11Y-01'),
 ('web-18-highlights', 'Highlights with source credit', 'WEB-08, RIGHT-04'),
 ('web-19-highlight-player', 'Highlight playing (was failing with YouTube error 153)', 'SEC-04'),
 ('web-20-profile-delete-card', 'Profile → Delete account', 'AUTH-12'),
 ('web-21-delete-wrong-password', 'Wrong password refused with a clear message', 'AUTH-12, A11Y-12'),
 ('web-22-delete-done', 'Deleted: confirmation page, signed out', 'AUTH-13, UAT-03'),
]
AND = [
 ('01-home', 'Home with live data (Android 16)', 'APP-01, APP-02, UAT-04'),
 ('02-me-signed-out', 'Me (guest)', 'APP-07'),
 ('03-me-about-legal', 'Me → About: Privacy, Terms, Contact, Copyright, Delete, Licences, Version (the developer credit shown here was removed on 30 Oct)', 'APP-07, APP-16, LEG-01'),
 ('04-licences', 'Open-source licences', 'APP-07'),
 ('05-sign-in', 'Sign in (1024 px logo, crisp)', 'AND-22, BR-01'),
 ('06-sign-in-error-message', 'Clear error message', 'A11Y-12'),
 ('07-signed-in', 'Signed in: Account → Delete account', 'AUTH-12, GP-11'),
 ('08-delete-account-screen', 'Delete account screen', 'AUTH-12, GP-11'),
 ('09-delete-wrong-password', 'Wrong password refused', 'AUTH-12'),
 ('10-deleted-confirmation', 'Deleted and signed out', 'AUTH-13, UAT-03'),
]
LIVE = [
 ('live-01-home-desktop', 'PRODUCTION https://goalstream.pro/ at 1440 px: loads with live data', 'UAT-01, WEB-01'),
 ('live-03-privacy', 'PRODUCTION /privacy, signed out', 'LEG-01'),
 ('live-04-delete-account', 'PRODUCTION /delete-account, signed out', 'LEG-07, GP-11'),
 ('live-05-source-main-tsx-exposed', 'FAIL: https://goalstream.pro/src/main.tsx serves the source code, dev-transformed (cropped; the full page also shows the server folder path)', 'SEC-15, SEC-16, SEC-19 · F-01'),
 ('live-06-ci-yml-exposed', 'FAIL (pentest #1): /.github/workflows/ci.yml is public; reviewed, no secrets in it', 'SEC-15 · F-01'),
 ('live-07-package-json-exposed', 'FAIL (pentest #3): /package.json is public', 'SEC-15, SEC-16 · F-01'),
 ('live-08-soft-404', 'FAIL: /nope-404-test shows "Page not found" but answers HTTP 200 (soft 404); footer links present', 'WEB-12, SEO-09, WEB-19 · F-01'),
 ('live-09-sitemap-not-xml', 'FAIL: /sitemap.xml opens the app instead of an XML sitemap', 'SEO-06 · F-01'),
]
def shots(folder, items, cls):
    out = ''
    for f, cap, ids in items:
        p = os.path.join(ROOT, 'screenshots', folder, f + '.png')
        if not os.path.exists(p):
            continue
        out += f'<figure class="{cls}"><img src="screenshots/{folder}/{f}.png"><figcaption><b>{E(f if f.startswith(folder) else folder + "-" + f)}</b> — {E(cap)}<br><span class="ids">{E(ids)}</span></figcaption></figure>'
    return out

gates = [
 ('Gate 1', 'Documented permission for every competition, channel, clip, crest and data feed', 'Open', 'Owner: SCP-01, RIGHT-01…03, DATA-01/07'),
 ('Gate 2', 'No test streams, credentials, debug keys, staging URLs, mock data or exposed admin tools in production builds', 'Fail', 'Android release build: Done (AND-06/07; https only; CI refuses http). WEBSITE: production runs the development build and exposes its source (SEC-15, 11 Nov). Fix F-01.'),
 ('Gate 3', 'Privacy Policy, Data safety and account deletion (web + Android) complete and matching behaviour', 'Ready', 'Pages and deletion done; owner enters Data safety answers (Doc)'),
 ('Gate 4', 'Reviewer access supplied in Play Console', 'Open', 'Owner: play_reviewer account on production (GP-12)'),
 ('Gate 5', 'All Critical items Done or approved N/A', 'Fail', f'{sum(1 for r in crit if r[3]=="F")} Critical items failed on production ({", ".join(r[0] for r in crit if r[3]=="F")}), {sum(1 for r in crit if r[3]=="O")} open (owner/legal), {sum(1 for r in crit if r[3]=="R")} Ready'),
 ('Gate 6', 'Load test passed; backups restore-tested; monitoring live', 'Ready', 'Restore drill PASS; load test PASS on a local production build. Production load test after F-01. Owner: uptime monitor and ALERT_EMAIL in production.'),
 ('Gate 7', 'Rollback rehearsed for web, API and Android', 'Open', 'Procedure written (runbook §5); rehearsal on staging'),
 ('Gate 8', 'Marketing claims within the licence', 'Ready', 'Listing text has no coverage claims; depends on Gate 1'),
 ('Gate 9', 'GoalStream and MediaBrust clearly separated', 'Done', 'No developer credit anywhere in the product (removed, as the owner asked); store publisher name (BR-10) owner'),
 ('Gate 10', 'Final sign-off table signed', 'Open', 'Owner'),
]
gate_rows = ''.join(f'<tr><td class="id">{g}</td><td>{E(t)}</td><td><span class="st st-{s.lower().replace("/","")}">{s}</span></td><td>{E(n)}</td></tr>' for g, t, s, n in gates)

DIAGRAM = '''<svg viewBox="0 0 900 330" class="diagram" xmlns="http://www.w3.org/2000/svg" font-family="Segoe UI, Arial" font-size="12">
<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#475569"/></marker></defs>
<g fill="#eef6ff" stroke="#2563eb"><rect x="20" y="30" width="170" height="56" rx="8"/><rect x="20" y="120" width="170" height="56" rx="8"/></g>
<text x="105" y="54" text-anchor="middle" font-weight="700">Website (React)</text><text x="105" y="72" text-anchor="middle">goalstream.pro · Caddy</text>
<text x="105" y="144" text-anchor="middle" font-weight="700">Android app (Flutter)</text><text x="105" y="162" text-anchor="middle">Play build · APK build</text>
<rect x="320" y="60" width="230" height="110" rx="10" fill="#ecfdf5" stroke="#059669"/>
<text x="435" y="86" text-anchor="middle" font-weight="700">GoalStream API (Node/Express)</text>
<text x="435" y="106" text-anchor="middle">REST /api/v1 · Socket.IO feed (patches)</text>
<text x="435" y="124" text-anchor="middle">stream relay · crash reports · monitor</text>
<text x="435" y="142" text-anchor="middle">rate limit · CORS · admin (MFA)</text>
<g fill="#fff7ed" stroke="#ea580c"><rect x="660" y="10" width="220" height="40" rx="8"/><rect x="660" y="60" width="220" height="40" rx="8"/><rect x="660" y="110" width="220" height="40" rx="8"/><rect x="660" y="160" width="220" height="40" rx="8"/><rect x="660" y="210" width="220" height="40" rx="8"/></g>
<text x="770" y="35" text-anchor="middle">RapidAPI football feed · ESPN fixtures</text>
<text x="770" y="85" text-anchor="middle">YouTube (official highlight channels)</text>
<text x="770" y="135" text-anchor="middle">News RSS (BBC, Guardian, ESPN, Sky)</text>
<text x="770" y="185" text-anchor="middle">Third-party stream sources</text>
<text x="770" y="235" text-anchor="middle">ip-api.com (country) · SMTP mail</text>
<rect x="320" y="230" width="230" height="70" rx="10" fill="#f5f3ff" stroke="#7c3aed"/>
<text x="435" y="256" text-anchor="middle" font-weight="700">MySQL + data/ folder</text>
<text x="435" y="276" text-anchor="middle">encrypted daily backup (off-site)</text>
<g stroke="#475569" stroke-width="1.6" fill="none" marker-end="url(#a)">
<path d="M190 58 L318 95"/><path d="M190 148 L318 130"/><path d="M552 100 L658 30"/><path d="M552 110 L658 80"/><path d="M552 120 L658 130"/><path d="M552 135 L658 180"/><path d="M552 150 L658 230"/><path d="M435 172 L435 228"/>
</g>
<text x="215" y="66" fill="#475569">https + wss</text><text x="215" y="160" fill="#475569">https + wss</text>
</svg>'''

CHANGES = [
 ('Backend (ftb_be)', [
  'Self-service account deletion <code>POST /api/me/delete</code> (password-confirmed; sessions, favourites, tickets removed; security log unlinked; confirmation email).',
  'Versioned API <code>/api/v1</code> (old paths kept) and a full OpenAPI contract with error codes (<code>openapi.yaml</code>).',
  '<code>GET /api/health</code> for uptime monitors (checks the database, works during maintenance).',
  'Crash reporting <code>POST /api/crash</code> with scrubbing of emails, tokens, query strings and secrets; Admin → Activity → Crashes.',
  'Monitoring and email alerts: feed failure or stale feed, API 5xx rate, crash spikes — and "resolved" messages (<code>server/monitor.ts</code>).',
  'Performance: 2-second shared micro-cache on fixtures/leagues/teams/search (30 s news), cached highlight lists and date formatter.',
  'Live feed sends patches (<code>feed=2</code>): a few KB per update instead of ~600 KB; older apps still get full snapshots.',
  'Plain-http streams reach the app through the encrypted relay, so the release app needs no cleartext traffic.',
  'CORS: private-network origins switch off automatically once a public https site is configured; warning for <code>*</code>.',
  'Encrypted backup and restore scripts (AES-256-GCM, 14-day rotation) with a passed restore drill.',
  'YouTube embeds moved to the privacy-enhanced domain; load-test tool; CI workflow. Tests: 67 pass.']),
 ('Website (ftb_fe)', [
  'Eight policy pages: About, Contact, Privacy, Terms, Cookies, Copyright & takedown, Disclaimer, Delete account — prerendered, in the sitemap, reachable during maintenance.',
  'Footer legal links; sign-up shows the 16+ / Terms / Privacy notice; account deletion on the profile.',
  'Fixed: YouTube highlights refused to play (error 153) because of the site-wide no-referrer policy.',
  'Security headers in Caddy: HSTS, Content-Security-Policy, Permissions-Policy, COOP; www and trailing-slash redirects; <code>/.well-known</code> (assetlinks.json, security.txt).',
  'PWA: complete manifest (192/512/maskable), service worker with offline page and an explicit "Refresh" update bar.',
  'Accessibility: skip link, contrast fixes, touch targets — axe reports 0 violations on 10 key pages; <code>lang="en-GB"</code>.',
  'Crash reporting, Google Play button and Android app strip (switched on by one setting at launch), bundle-size budget in CI, local production preview with the real headers.']),
 ('Android app (ftb_app) — version 1.1.0 (10100)', [
  'Two release flavours: <b>play</b> (Google Play: no install-packages permission, updates via Play) and <b>direct</b> (the APK with its own updater).',
  'Release builds: R8 minification and resource shrinking, not debuggable, must be signed with the release key (no silent debug-key fallback).',
  'HTTPS only (network security config, system CAs only), backups disabled, predictive back enabled.',
  'Sign-in token moved to Android Keystore-backed secure storage, with automatic migration from older versions.',
  'Me → Delete account; Privacy, Terms, Contact, Copyright and licences in About.',
  'Crash reporting; live feed patches (much less mobile data); highlights on the privacy-enhanced YouTube domain.',
  'App size: 26 MB of oversized logo images replaced by 1024 px copies (bundle 99.6 → 70.5 MB), masters kept outside the app.',
  'Tests: secure storage migration, account deletion, feed patches added — all pass; flutter analyze clean.']),
]
CHANGES.append(('Launch evidence (this report)', [
  'The penetration test of 31 Oct 2026 was triaged finding by finding, each with a retest command (Section 3). It is filed as <code>docs/pentest_result_2026-10-31.pdf</code>.',
  'Every claim that could be tested from outside was re-tested against the LIVE site and API with a repeatable read-only script, <code>build-report/live_checks.sh</code>. Output: <code>logs/live-production-checks-2026-11-11.txt</code>.',
  'Eight production screenshots (<code>screenshots/live</code>).',
  'The status "Fail" (the checklist\'s own status rule) is used for items that work in the build but fail on production; each Fail row names its fix.']))
changes_html = ''.join(f'<h3>{E(t)}</h3><ul>' + ''.join(f'<li>{c}</li>' for c in cs) + '</ul>' for t, cs in CHANGES)

n = lambda k: count(lambda r: r[3] == k)
crit_n = lambda k: sum(1 for r in crit if r[3] == k)
scan_rows = ''.join(
    f'<tr><td class="id">{a}</td><td>{E(sev)}</td><td>{E(title)}</td><td>{link_evidence(verdict)}</td><td>{E(real)}</td><td>{link_evidence(fix)}</td><td>{E(ids)}</td>'
    f'<td><code>{E(RETEST[a][0])}</code><br>Expect: <b>{E(RETEST[a][1])}</b></td></tr>'
    for a, sev, title, verdict, real, fix, ids in SCAN)
path_html = ''.join(f'<li><b>{E(who)}:</b> {E(what)}</li>' for who, what in PATH_TO_GO)
fixes_html = ''.join(
    f'<div class="fixbox"><h3><b class="fx">{fid}</b> {E(title)} <span class="p p-{prio[0]}">{prio}</span></h3>'
    f'<p><b>What is wrong:</b> {E(why)}</p><ol>' + ''.join(f'<li>{st}</li>' for st in steps) + f'</ol><p class="ids">Closes: {E(closes)}</p></div>'
    for fid, prio, title, why, steps, closes in FIXES)
extra_html = ''.join(f'<li>{x}</li>' for x in EXTRA)
fail_rows = [r for r in all_rows if r[3] == 'F']

page = f'''<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>GoalStream — Launch Evidence Report</title>
<style>
@page {{
  size: A4; margin: 17mm 13mm 17mm 13mm;
  @top-left {{ content: "GoalStream  ·  Launch Evidence Report"; font: 600 7.4pt "Segoe UI", Arial; color: #0A1524; vertical-align: bottom; padding-bottom: 3mm; }}
  @top-right {{ content: "CONFIDENTIAL"; font: 700 7pt "Segoe UI", Arial; letter-spacing: 1.2px; color: #b91c1c; vertical-align: bottom; padding-bottom: 3mm; }}
  @bottom-left {{ content: "Response to Launch Audit & Acceptance Checklist v1.3  ·  Version {DOC_VERSION}  ·  {DOC_DATE}"; font: 7.2pt "Segoe UI", Arial; color: #64748b; vertical-align: top; padding-top: 3mm; }}
  @bottom-right {{ content: "Page " counter(page) " of " counter(pages); font: 600 7.4pt "Segoe UI", Arial; color: #0A1524; vertical-align: top; padding-top: 3mm; }}
}}
@page :first {{ margin: 0; @top-left {{ content: none; }} @top-right {{ content: none; }} @bottom-left {{ content: none; }} @bottom-right {{ content: none; }} }}
* {{ -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
body {{ font: 9.4pt/1.45 "Segoe UI", Arial, sans-serif; color: #0f172a; margin: 0; }}
h2 small {{ font-weight: 400; color: #64748b; font-size: 9.5pt; margin-left: 6px; }}
.cover {{ width: 210mm; height: 297mm; box-sizing: border-box; padding: 20mm 20mm 16mm; color: #e2e8f0; position: relative; overflow: hidden;
  background: radial-gradient(120% 70% at 85% 0%, #12305a 0%, rgba(18,48,90,0) 60%), linear-gradient(160deg, #0A1524 0%, #0b1a30 55%, #071020 100%);
  display: flex; flex-direction: column; break-after: page; }}
.cover .topline {{ display: flex; justify-content: space-between; align-items: center; font-size: 8pt; letter-spacing: 2.4px; font-weight: 600; color: #94a3b8; }}
.cover .badge {{ border: 1px solid #f87171; color: #fecaca; padding: 2px 9px; border-radius: 999px; letter-spacing: 1.6px; font-size: 7.4pt; }}
.cover .logo {{ display: block; width: 112mm; margin: 22mm auto 12mm; }}
.cover .bar {{ height: 3px; width: 64mm; border-radius: 3px; margin: 0 0 9mm; background: linear-gradient(90deg, #84cc16, #22c55e 45%, #0ea5e9); }}
.cover .kicker {{ font-size: 9pt; letter-spacing: 3px; font-weight: 700; color: #4ade80; margin: 0 0 3mm; }}
.cover h1 {{ font-size: 27pt; line-height: 1.15; color: #fff; margin: 0 0 4mm; letter-spacing: -0.4px; }}
.cover .sub {{ font-size: 12pt; color: #cbd5e1; margin: 0 0 3mm; }}
.cover .scope {{ font-size: 9pt; color: #94a3b8; letter-spacing: 0.6px; margin: 0; }}
.cover .facts {{ margin-top: auto; display: grid; grid-template-columns: 1fr 1fr; gap: 0; border: 1px solid rgba(148,163,184,.28); border-radius: 10px; background: rgba(15,23,42,.55); overflow: hidden; }}
.cover .facts div {{ padding: 4mm 5mm; border-bottom: 1px solid rgba(148,163,184,.18); }}
.cover .facts div:nth-child(odd) {{ border-right: 1px solid rgba(148,163,184,.18); }}
.cover .facts div:nth-last-child(-n+2) {{ border-bottom: 0; }}
.cover .facts span {{ display: block; font-size: 6.8pt; letter-spacing: 1.6px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 1mm; }}
.cover .facts b {{ font-size: 9.2pt; color: #f1f5f9; font-weight: 600; }}
.cover .foot {{ display: flex; justify-content: space-between; margin-top: 7mm; font-size: 7.4pt; color: #64748b; }}
.doc h2 {{ margin-top: 0; }}
table.ctl th {{ width: 27%; background: #f1f5f9; color: #0A1524; font-size: 8.3pt; }}
table.ctl td {{ font-size: 8.6pt; }}
.toc {{ margin-top: 8mm; }}
.toc ol {{ list-style: none; padding: 0; margin: 0; }}
.toc li {{ display: flex; align-items: baseline; padding: 2.1mm 0; border-bottom: 1px solid #e2e8f0; font-size: 10pt; }}
.toc li .no {{ width: 9mm; font-weight: 700; color: #16a34a; }}
.toc li .t {{ flex: 1; }}
.toc li .pg {{ font-weight: 700; color: #0A1524; min-width: 8mm; text-align: right; }}
h1 {{ font-size: 30pt; margin: 0 0 4px; letter-spacing: -0.5px; }}
h2 {{ font-size: 15pt; color: #0A1524; margin: 0 0 10px; padding-bottom: 6px; border-bottom: 1px solid #e2e8f0; background: linear-gradient(90deg, #84cc16, #22c55e 45%, #0ea5e9) left bottom / 62mm 3px no-repeat; break-after: avoid; }}
h3 {{ font-size: 11pt; margin: 14px 0 6px; break-after: avoid; }}
h3 small {{ font-weight: 400; color: #64748b; font-size: 8.5pt; }}
.page {{ break-before: page; }}
table {{ border-collapse: collapse; width: 100%; }}
th, td {{ border: 1px solid #cbd5e1; padding: 4px 6px; vertical-align: top; text-align: left; }}
th {{ background: #0A1524; color: #fff; font-weight: 600; font-size: 8.5pt; }}
tr {{ break-inside: avoid; }}
td.n {{ text-align: center; width: 46px; }}
td.id {{ white-space: nowrap; font-weight: 700; width: 62px; }}
td.ev {{ font-size: 8.3pt; color: #334155; }}
.items td:nth-child(3) {{ width: 30%; }}
.p {{ font-size: 7.6pt; font-weight: 700; padding: 1px 5px; border-radius: 3px; white-space: nowrap; }}
.p-C {{ background: #fee2e2; color: #b91c1c; }} .p-H {{ background: #fef3c7; color: #b45309; }} .p-M {{ background: #dbeafe; color: #1d4ed8; }}
.st {{ font-size: 7.8pt; font-weight: 700; padding: 1px 6px; border-radius: 10px; white-space: nowrap; }}
.st-done {{ background: #dcfce7; color: #15803d; }} .st-ready {{ background: #e0f2fe; color: #0369a1; }}
.st-open {{ background: #fef3c7; color: #92400e; }} .st-na {{ background: #f1f5f9; color: #475569; }}
.st-fail {{ background: #b91c1c; color: #fff; }}
.s-done {{ color: #15803d; }} .s-ready {{ color: #0369a1; }} .s-open {{ color: #92400e; font-weight: 700; }} .s-na {{ color: #64748b; }}
.s-fail {{ color: #b91c1c; font-weight: 800; }}
.upd {{ display: inline-block; margin-top: 3px; font-size: 6.8pt; font-weight: 700; color: #7c3aed; border: 1px solid #c4b5fd; border-radius: 3px; padding: 0 3px; white-space: nowrap; }}
.fx {{ color: #b91c1c; white-space: nowrap; }}
.fixbox {{ border: 1px solid #fecaca; border-left: 4px solid #b91c1c; border-radius: 6px; padding: 6px 12px 4px; margin: 8px 0; break-inside: avoid; }}
.fixbox h3 {{ margin: 4px 0 4px; }} .fixbox p {{ margin: 3px 0; }} .fixbox ol {{ margin: 3px 0 5px; padding-left: 20px; }}
.kpis {{ display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin: 10px 0 14px; }}
.kpi {{ border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; }}
.kpi b {{ display: block; font-size: 17pt; }}
.kpi span {{ color: #475569; font-size: 8.3pt; }}
.box {{ border-left: 4px solid #dc2626; background: #fef2f2; padding: 10px 12px; margin: 10px 0; }}
.box.ok {{ border-color: #16a34a; background: #f0fdf4; }} .box.info {{ border-color: #2563eb; background: #eff6ff; }}
pre.log {{ font: 7.6pt/1.35 Consolas, monospace; background: #f8fafc; border: 1px solid #e2e8f0; padding: 7px 9px; white-space: pre-wrap; word-break: break-word; break-inside: avoid; margin: 4px 0 10px; }}
code {{ font: 8.4pt Consolas, monospace; background: #f1f5f9; padding: 0 3px; }}
ul {{ margin: 4px 0 8px; padding-left: 18px; }} li {{ margin: 2px 0; }}
.shots {{ display: grid; gap: 10px; }}
.shots.web {{ grid-template-columns: 1fr 1fr; }}
.shots.and {{ grid-template-columns: repeat(4, 1fr); }}
figure {{ margin: 0; break-inside: avoid; border: 1px solid #cbd5e1; border-radius: 6px; padding: 5px; }}
figure img {{ width: 100%; display: block; border-radius: 3px; max-height: 120mm; object-fit: contain; object-position: top; background: #0b1220; }}
figure.full img {{ max-height: none; }}
figcaption {{ font-size: 7.8pt; margin-top: 4px; color: #334155; }}
.ids {{ color: #16a34a; font-weight: 700; }}
.diagram {{ width: 100%; height: auto; border: 1px solid #e2e8f0; border-radius: 8px; }}
.pt td {{ font-size: 8pt; }} .pt td:nth-child(3) {{ width: 13%; }} .pt td:nth-child(4) {{ width: 31%; }} .pt td:nth-child(5) {{ width: 9%; }} .pt td:nth-child(7) {{ width: 8%; }} .pt td:nth-child(8) {{ width: 24%; }} .pt code {{ font-size: 7.2pt; word-break: break-all; }}
.key2 {{ margin: 6px 0 10px; }} .key2 th {{ width: 22%; background: #f1f5f9; color: #0f172a; }}
.avoid {{ break-inside: avoid; }}
.own td {{ font-size: 8.3pt; }} .own td:nth-child(1) {{ width: 8%; white-space: nowrap; font-weight: 700; }} .own td:nth-child(2) {{ width: 8%; }} .own td:nth-child(3) {{ width: 7%; }} .own td:nth-child(4) {{ width: 22%; }} .own td:nth-child(5) {{ color: #334155; }}
.sum td {{ padding: 2.6px 6px; font-size: 8.4pt; }} .sum td:nth-child(2) {{ width: 46%; white-space: nowrap; }} .sum td.n {{ width: 38px; }} .sum tr.tot td {{ background: #f1f5f9; border-top: 2px solid #0A1524; }}
.key {{ margin: 6px 0 4px; }} .key td {{ border: 0; padding: 2px 6px; }}
</style></head><body>

<div class="cover">
  <div class="topline"><span>LAUNCH EVIDENCE REPORT</span><span class="badge">CONFIDENTIAL</span></div>
  <img class="logo" src="data:image/png;base64,{LOGO}" alt="GoalStream">
  <div class="bar"></div>
  <p class="kicker">DEVELOPER EVIDENCE · PENETRATION-TEST RESPONSE</p>
  <h1>Launch Audit &amp; Acceptance Checklist</h1>
  <p class="sub">Evidence for all 435 checklist items, verification of the penetration test, and the remediation plan</p>
  <p class="scope">WEBSITE · ANDROID APP · BACKEND API · ADMIN CONSOLE</p>
  <div class="facts">
    <div><span>Product</span><b>GoalStream · goalstream.pro</b></div>
    <div><span>Reference checklist</span><b>Version 1.3 · 26–27 October 2026</b></div>
    <div><span>Penetration test</span><b>31 October 2026 · 7 findings</b></div>
    <div><span>Verified on production</span><b>{REVIEW}</b></div>
    <div><span>Release covered</span><b>API 1.1.0 · Android 1.1.0 (10100)</b></div>
    <div><span>Document</span><b>Version {DOC_VERSION} · {DOC_DATE}</b></div>
  </div>
  <div class="foot"><span>Prepared for the GoalStream product owner and the audit team</span><span>Contains details of open security findings — do not distribute further</span></div>
</div>

<section class="doc"><h2>Document control</h2>
<table class="ctl">
 <tr><th>Title</th><td>GoalStream — Launch Evidence Report</td></tr>
 <tr><th>Version / date</th><td>{DOC_VERSION} · {DOC_DATE}</td></tr>
 <tr><th>Status</th><td>Issued for audit review. Overall launch decision on {REVIEW}: <b style="color:#b91c1c">NO-GO</b> (see Section 1).</td></tr>
 <tr><th>Classification</th><td><b>Confidential.</b> Describes security findings that are not yet fixed on production. Distribution: GoalStream product owner and the audit team only.</td></tr>
 <tr><th>Prepared by</th><td>GoalStream development team</td></tr>
 <tr><th>Reference documents</th><td>1. GoalStream – Full Website + Android + iOS Launch Audit &amp; Developer Acceptance Checklist, version 1.3 (MediaBrust, 26–27 October 2026)<br>2. Penetration test report, goalstream.pro, scan ID 20261031-122942-goalstream-pro-7702 (31 October 2026)</td></tr>
 <tr><th>Scope</th><td>Website (desktop, mobile web, PWA), Android app (Google Play build and direct APK), shared backend/API, admin console. iOS out of scope (owner instruction, 29 October 2026).</td></tr>
 <tr><th>Evidence period</th><td>29–30 October 2026: build and tests on a local production build against the real database and live data feed; Android 16 emulator.<br>31 October 2026: penetration test (automated external test; 7 findings).<br>{REVIEW}: verification of every finding and claim against the live production site and API.</td></tr>
 <tr><th>Checklist result</th><td>435 items in 28 sections, 165 Critical — {n("D")} Done · {n("R")} Ready · <b style="color:#b91c1c">{n("F")} Fail</b> · {n("O")} Open · {n("N")} N/A</td></tr>
</table>
<div class="toc"><h3>Contents</h3><ol>
{''.join(f'<li><span class="no">{no}</span><span class="t">{E(t)}</span><span class="pg">{TOC_PAGES.get(no, "")}</span></li>' for no, t in TOC)}
</ol></div>
</section>

<section class="page"><h2>1. Summary and path to GO</h2>
<div class="box"><b>Go / No-Go on {REVIEW}: NO-GO.</b><br>
• <b>{crit_n("F")} Critical items FAIL on production</b> ({", ".join(r[0] for r in crit if r[3]=="F")}) and Gate 2 fails. These are developer and deployment fixes: F-01…F-04, about half a day of work plus DNS propagation. Section 3 gives each fix step by step.<br>
• <b>{crit_n("O")} Critical items are Open</b>. They cannot be closed with code: licences and rights (Gate 1), store-console and account steps, the on-call rota and the production smoke test.<br>
Section 5 lists every Fail and Open item, Fails first.</div>
<div class="kpis">
 <div class="kpi"><b>{n("D")}</b><span>Done — proved, evidence attached</span></div>
 <div class="kpi"><b>{n("R")}</b><span>Ready — built and tested; one production / console step left</span></div>
 <div class="kpi"><b style="color:#b91c1c">{n("F")}</b><span>Fail — tested on production and broken (fix named)</span></div>
 <div class="kpi"><b style="color:#92400e">{n("O")}</b><span>Open — owner, legal, console or live-match test</span></div>
 <div class="kpi"><b>{n("N")}</b><span>N/A — reason given (iOS, payments, push, DRM…)</span></div>
</div>
<div class="avoid"><h3>Path to GO</h3><ol>{path_html}</ol></div>
<h3>Key results</h3>
<ul>
 <li><b>Load test (PERF-07):</b> 300 requests/s (3× an assumed launch peak) with 1,000 live sockets for 60 s — p95 90 ms, p99 149 ms, 0 errors in 18,000 requests. Maximum sustained: 499 requests/s with 0 errors.</li>
 <li><b>Account deletion (AUTH-12/13, UAT-03, GP-11):</b> PASS through the API, in the Android app and on the website; the account, sessions, favourites and tickets are gone and the old token is refused.</li>
 <li><b>Accessibility (A11Y-10):</b> axe-core WCAG 2.0–2.2 A/AA — 0 violations on 10 key pages after fixes.</li>
 <li><b>Production check (11 Nov) — the most important result:</b> <b>the public website is the Vite development server, not the production build.</b> It serves its source (<code>/src</code>, <code>/package.json</code>, <code>/.github/workflows/ci.yml</code>, <code>/node_modules</code>) and sends none of the website security headers (no HSTS, no CSP). It also has no prerendered pages, no XML sitemap, soft 404s, no service worker and no compression. The build and the Caddy config that fix all of this already exist and pass their tests; they were never installed on the server. One deployment step (<b class="fx">F-01</b>) closes pentest findings #1, #2, #3 and #7 and {sum(1 for r in fail_rows if 'F-01' in r[4])} of the {len(fail_rows)} Fail rows.</li>
 <li><b>Penetration test (31 Oct):</b> 0 Critical, 0 High, 1 Medium, 6 Low. All 7 were confirmed on 11 Nov, and none is fixed yet. The verification rates one of them High (#1, root cause F-01). API: full header set, CORS refuses foreign origins, no exposed files, MySQL not reachable from outside. Dependency audits: 0 vulnerabilities. Android: token in Keystore-backed storage, HTTPS-only release app.</li>
 <li><b>Backups (PERF-11):</b> encrypted backup and restore drill — 26/26 tables, identical row counts.</li>
 <li><b>Two real faults found and fixed:</b> YouTube highlights were refused by YouTube on the live site (error 153 — SEC-04, exactly as the audit warned); the live feed sent ~600 KB to every viewer on every update (PERF-13).</li>
</ul>
<h3 class="page">Status by checklist section</h3>
<table class="key"><tr><td><span class="st st-done">Done</span></td><td>Proved; the evidence is named in the row.</td><td><span class="st st-ready">Ready</span></td><td>Implemented and tested; one production or store-console step remains.</td></tr>
<tr><td><span class="st st-fail">Fail</span></td><td>Tested and broken; the fix (F-01…F-05, Section 3) is named in the row.</td><td><span class="st st-open">Open</span></td><td>Cannot be closed with code: owner, legal, console, or a live-match test.</td></tr>
<tr><td><span class="st st-na">N/A</span></td><td>Does not apply; the reason is given.</td><td></td><td></td></tr></table>
<p><b>Evidence references:</b> <b>S:</b> screenshot (Section 9) · <b>L:</b> test log (Section 10) · <b>C:</b> code change in the repository · <b>Doc:</b> supporting document.</p>
<table class="sum"><thead><tr><th>Code</th><th>Section</th><th>Items</th><th>Critical</th><th>Done</th><th>Ready</th><th>Fail</th><th>Open</th><th>N/A</th></tr></thead>
<tbody>{summary}<tr class="tot"><td></td><td><b>TOTAL</b></td><td class="n"><b>435</b></td><td class="n"><b>{len(crit)}</b></td>{totals}</tr></tbody></table>
</section>

<section class="page"><h2>2. Decision needed before anything else <small>SCP-01 · Gate 1</small></h2>
<div class="box"><p><b>GoalStream plays live video from third-party sources.</b> The site and the app request stream links per match (<code>/api/matches/:id/streams</code>), and links that a browser cannot play directly are passed through GoalStream's own server (<code>/api/relay</code>). The site describes itself as "links to publicly listed streams", but relaying is more than linking.</p>
<p>Without written licences for those competitions and territories, Google Play is very likely to reject or remove the app under its intellectual-property policy, and rights holders can have the site taken down. This decision changes 60+ checklist items (RIGHT, PLAY, PLAYA, UAT-06…16).</p>
<p><b>Options for the product owner:</b> (a) obtain licences and record them in a rights matrix (RIGHT-01); (b) launch as scores, fixtures, highlights and news only — streams switched off for everyone in Admin → Streams, or left out of the Play build; (c) keep streams on the website only and ship the Play build without them.</p></div>
<div class="box info"><b>Related owner items:</b> data-feed licences for RapidAPI, ESPN fixtures and LiveScore badges (DATA-01/07, RIGHT-02/03). The country lookup uses <b>ip-api.com's free tier</b>, which is for non-commercial use over plain http. Use the CF-IPCountry header the code already supports (by putting Cloudflare in front) or a licensed GeoIP database (PRIV-08).</div>

</section>

<section class="page"><h2>3. Penetration test and production verification <small>31 October · {REVIEW}</small></h2>
<table class="key2"><tr><th>Pentest</th><td>Doc: pentest_result_2026-10-31.pdf · scan ID 20261031-122942-goalstream-pro-7702 · 31 Oct 2026, 12:29–12:43</td></tr>
<tr><th>Type and tools</th><td>Automated external test, unauthenticated: subfinder (subdomains), httpx (probing), katana (crawl), nmap (ports and services), nuclei (known misconfigurations and exposures), testssl (TLS)</td></tr>
<tr><th>Scope</th><td>goalstream.pro, www.goalstream.pro, api.goalstream.pro, mail.goalstream.pro</td></tr>
<tr><th>Result</th><td>0 Critical · 0 High · 1 Medium · 6 Low — 7 open, 0 fixed</td></tr>
<tr><th>Not covered</th><td>Signed-in areas, authorisation between accounts, business logic and the Android app. These rest on the code review and API tests in this report (SEC-07, SEC-09, AUTH-*, AND-13…16).</td></tr></table>
<p><b>Method.</b> Each pentest finding was re-checked by hand. Then every checklist claim that can be tested from outside was re-tested against <b>https://goalstream.pro</b> and <b>https://api.goalstream.pro</b> on {REVIEW}. The script <code>build-report/live_checks.sh</code> makes GET/HEAD requests only, with no load and no exploit payloads; for files that should not be public it records only the status and size. Output: L: live-production-checks-2026-11-11.txt. Screenshots: S: live-01…09 (Section 9).</p>
<div class="box"><b>Root cause of most findings:</b> the website on the server runs as <code>vite</code> in development mode (a pm2-managed process running as the root user), with a hand-made Caddy config in front. The production build (<code>npm run build</code>: bundled, prerendered, sitemap, service worker) and the production Caddy config (<code>deploy/Caddyfile</code> + <code>site.caddy</code>: all security headers, www, 404s, caching, compression) exist in the repository and pass locally. They were never installed. <code>deploy/Caddyfile</code> itself warns: "Never serve the public site with npm run dev". The server's update script (<code>ftb_fe/deploy/update.sh</code>) keeps restarting the dev server.</div>
<h3>3.1 The seven pentest findings, verified, with fix and retest</h3>
<table class="items pt"><thead><tr><th>#</th><th>Pentest</th><th>Finding</th><th>Verified 11 Nov</th><th>Real severity</th><th>Fix</th><th>Checklist</th><th>Retest (closed when)</th></tr></thead><tbody>{scan_rows}</tbody></table>
<h3>3.2 Found on 11 November beyond the pentest</h3><ul>{extra_html}</ul>
<h3>3.3 Fixes (all developer / deployment work, with no owner decision needed)</h3>
{fixes_html}
</section>

<section class="page"><h2>4. Architecture <small>HND-05</small></h2>
{DIAGRAM}
<p>One API serves both clients. Fixtures are pushed over Socket.IO, with full snapshots for older apps and patches for current ones. Accounts and activity live in MySQL; uploaded APKs, ad media and generated secrets live in <code>data/</code>; both go into the encrypted daily backup. <b>Production today:</b> both hostnames resolve to one server running Caddy, the API and the website dev server (both under pm2; the dev server until F-01) and a mail server. There is no CDN in front (SEC-24).</p>
</section>

<section class="page"><h2>5. Failed and open items <small>Fails first, then by priority</small></h2>
<table class="own"><thead><tr><th>ID</th><th>Priority</th><th>Status</th><th>Item</th><th>What is needed</th></tr></thead><tbody>{owner_rows}</tbody></table>
</section>

<section class="page"><h2>6. What was changed in this release <small>HND-12</small></h2>{changes_html}</section>

<section style="margin-top:9mm"><h2>7. Mandatory launch gates</h2>
<table><thead><tr><th>Gate</th><th>Condition</th><th>Status</th><th>Notes</th></tr></thead><tbody>{gate_rows}</tbody></table>
<p style="margin-top:10px"><b>Exceptions to record in the sign-off table:</b> all IOS-* items (iOS out of scope, owner instruction 29 Oct 2026). Optional: a manual penetration test beyond the automated pentest of 31 Oct (owner decision).</p>
</section>

<section class="page"><h2>8. Full checklist with status and evidence</h2>{sections_html}</section>

<section class="page"><h2>9. Screenshots</h2>
<p><b>Production (live, {REVIEW}):</b> headless Chrome, fresh profile, against https://goalstream.pro. <b>Website (29–30 Oct):</b> headless Chrome against the local production build, served with the exact headers of <code>deploy/site.caddy</code>, with the real API and data; this is what production will look like after F-01. <b>Android:</b> debug build of release 1.1.0 on an Android 16 emulator, against the same API.</p>
<h3>Production — live site, {REVIEW}</h3><div class="shots web">{shots("live", LIVE, "")}</div>
<h3 class="page">Website — local production build (29–30 Oct)</h3><div class="shots web">{shots("web", WEB, "")}</div>
<h3 class="page">Android app</h3><div class="shots and">{shots("android", AND, "full")}</div>
</section>

<section class="page"><h2>10. Test logs <small>excerpts</small></h2>
<h3>Live production checks — {REVIEW} (Gate 2, SEC, SEO, PWA, PERF, API-08)</h3>{log("live-production-checks-2026-11-11.txt")}
<h3 class="page">PERF-07 Load test — target load (3× peak, local production build)</h3>{log("loadtest-target-3x.txt")}
<h3>PERF-07 Load test — capacity (back-to-back requests)</h3>{log("loadtest-capacity-closed-loop.txt")}
<h3>Before the fixes (first run, for comparison)</h3>{log("loadtest-run1-before-fix.txt", 6)}
<h3>UAT-03 / AUTH-12 / AUTH-13 Account deletion through the API</h3>{log("uat-account-deletion.txt", start="1. Test")}
<h3>SEC-05 / SEC-10 / SEC-15 / SEC-16 Security checks on the API</h3>{log("security-checks.txt")}
<h3>SEC-02 / SEC-03 / SEO / PWA Website checks</h3>{log("website-checks.txt")}
<h3>A11Y / WEB-14 / AUTH-12 Browser checks</h3>{log("website-browser-checks.txt")}
<h3>SEC-04 YouTube referrer test</h3>{log("sec04-youtube-referrer.txt")}
<h3>AND-15 / AUTH-09 Token storage on the phone</h3>{log("android-token-storage.txt")}
<h3>AUTH-12 In-app deletion — database and phone afterwards</h3>{log("android-delete-account.txt")}
<h3>AND-06 / AND-08 / AND-11 / AND-22 Release build checks</h3>{log("android-release-checks.txt")}
<h3>PERF-11 Backup and restore drill</h3>{log("restore-drill.txt")}
<h3>MON-04 Crash reporting and scrubbing</h3>{log("crash-reporting.txt")}
<h3>SEC-13 Dependency audit</h3>{log("dependency-audit.txt")}
<h3>PERF-02 Bundle budget</h3>{log("bundle-budget.txt", 4)}
<h3>Automated tests</h3>{log("automated-tests.txt")}
</section>

<section class="page"><h2>11. Final launch sign-off</h2>
<p>Sign only after Sections 3 and 5 of the checklist are complete.</p>
<table><thead><tr><th style="width:28%">Role</th><th>Name</th><th style="width:16%">Go / No-Go</th><th>Date &amp; time</th><th>Signature</th></tr></thead><tbody>
{''.join(f'<tr style="height:30px"><td><b>{r}</b></td><td></td><td>☐ Go ☐ No-Go</td><td></td><td></td></tr>' for r in ["Product owner (GoalStream)","Developer lead","QA / UAT lead","Security reviewer","Legal / rights owner","Android release owner","Web / backend release owner","Operations / on-call lead"])}
</tbody></table>
<h3>Open exceptions accepted by the product owner</h3>
<table><thead><tr><th style="width:11%">Item ID</th><th style="width:47%">Reason / risk accepted</th><th style="width:14%">Owner</th><th style="width:12%">Fix date</th><th>Approved by</th></tr></thead><tbody>
<tr><td>SEC-22</td><td>Manual penetration test (signed-in areas, business logic) beyond the automated pentest of 31 Oct 2026 — only if the owner decides not to commission one</td><td></td><td></td><td></td></tr>
<tr><td>IOS-01…26</td><td>iOS app out of scope for this launch (no iOS release owner needed)</td><td></td><td></td><td></td></tr>
<tr style="height:26px"><td></td><td></td><td></td><td></td><td></td></tr><tr style="height:26px"><td></td><td></td><td></td><td></td><td></td></tr>
</tbody></table>
</section>
</body></html>'''

open(os.path.join(ROOT, 'report.html'), 'w', encoding='utf-8').write(page)
print('report.html written', len(page) // 1024, 'KB')
