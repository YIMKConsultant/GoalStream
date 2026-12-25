# Production verification of 11 November 2026, applied on top of items.py (29–30 Oct build evidence).
#
# Inputs:
#   - Penetration test (automated external scan), 31 Oct 2026 (scan ID 20261031-122942-goalstream-pro-7702;
#     subfinder, httpx, katana, nmap, nuclei, testssl) — Doc: pentest_result_2026-10-31.pdf
#   - Live production checks, 11 Nov 2026 — L: live-production-checks-2026-11-11.txt
#     (build-report/live_checks.sh, read-only GET/HEAD requests) and S: live-01…09.
#
# Status F = Fail — tested on production and broken (checklist status rule). Every F row names
# its fix (F-01…F-05, Section 3 of the report) and the scan finding it matches (#1…#7).
#
# id: (status, evidence)   — evidence replaces the 30 Oct text for that row.

LIVE = 'L: live-production-checks-2026-11-11.txt'

UPDATES = {
# ── Security ───────────────────────────────────────────────────────────────
"SEC-01": ("F", f"Live 11 Nov: http → https 308 on goalstream.pro and api; Let's Encrypt certificate valid to 22 Jan 2027; TLS 1.2/1.3 only (1.0/1.1 refused). FAIL: www.goalstream.pro has a DNS record (CNAME) but the TLS handshake fails — the server has no certificate or site block for it. Fix F-01 (the repo Caddyfile has the www block). SSL Labs grade: owner, after the fix. {LIVE} §7."),
"SEC-02": ("F", f"Pentest findings #6 and #7, confirmed live 11 Nov: no Strict-Transport-Security on goalstream.pro or api.goalstream.pro. The header is in deploy/site.caddy, but that config is not running. The API only adds HSTS when TRUST_PROXY=true, and production does not set it. Fix F-01 (website), F-02 (API). {LIVE} §1–2."),
"SEC-03": ("F", f"API: full set live (CSP, nosniff, X-Frame-Options DENY, Permissions-Policy, COOP, Referrer-Policy). WEBSITE: none of them are sent — no CSP, nosniff, X-Frame-Options, Permissions-Policy or Referrer-Policy header (only the meta tag). Production does not use site.caddy. Fix F-01. {LIVE} §1."),
"SEC-05": ("D", f"Re-verified live 11 Nov: a foreign Origin gets no Access-Control-Allow-Origin, its preflight gets 403; https://goalstream.pro is allowed. {LIVE} §9. Earlier: L: security-checks.txt."),
"SEC-11": ("D", "No secrets in source or bundles. Live 11 Nov: the dev server exposes the website's source (see SEC-15). It was reviewed and holds no keys or secrets, only the public API URL. .env and .git answer 403. The GitHub repos are private. ftb_fe/.env holds only the public API URL."),
"SEC-13": ("D", "Re-run 11 Nov including dev dependencies: npm audit 0 vulnerabilities on website and backend. The live server runs Vite 6.4.5, the same as the audited lock file. L: dependency-audit.txt."),
"SEC-15": ("F", f"Pentest findings #1–#3, confirmed and wider live 11 Nov. These answer 200: /.github/workflows/ci.yml, /package.json, /package-lock.json, /src/* (all source), /vite.config.ts, /tsconfig.json, /deploy/site.caddy, /scripts/*, /node_modules/*. Blocked: .env, .env.*, .git (403, Vite's deny list). ROOT CAUSE: the public website is the Vite development server (MODE=development) behind Caddy, not the built dist/. Fix F-01. S: live-05, live-06, live-07; {LIVE} §3–4."),
"SEC-16": ("F", f"API passes (no Server or X-Powered-By header, JSON errors with no stack trace). WEBSITE fails: the lock files disclose every dependency version, /node_modules/vite/package.json gives the Vite version, and served modules show the server's folder path. Fix F-01. S: live-05; {LIVE} §4."),
"SEC-18": ("R", "Backups AES-256-GCM (C). nmap, 31 Oct pentest: only 80/443 (Caddy) and the mail ports 465/587/993 are open; MySQL (3306) and the API port (3000) cannot be reached from the internet. Owner: disk encryption at the host."),
"SEC-19": ("R", "Per-admin permissions exist. Owner: access review. Live 11 Nov: the website process runs as the root user (visible in served module paths). Run Node services as an unprivileged user (part of F-01)."),
"SEC-22": ("F", "Pentest done 31 Oct 2026 (Doc: pentest_result_2026-10-31.pdf; automated external scan: subfinder, httpx, katana, nmap, nuclei, testssl): 0 Critical, 0 High, 1 Medium, 6 Low. All 7 were confirmed on 11 Nov and 0 are fixed. The verification also found one High root cause (F-01) behind 4 of them. The item requires every Critical/High finding fixed and retested, so it fails until F-01…F-04 are deployed and the same scan is re-run (F-05). Scope note: the scan is unauthenticated, so authorisation (SEC-09), injection (SEC-07) and account flows (AUTH) rest on the code review and API tests in this report. A manual pentest remains an owner decision."),
"SEC-06": ("R", "React escapes all output; no dangerouslySetInnerHTML or eval in the code (code review). The pentest (nuclei, 31 Oct) reported no XSS. The strict Content-Security-Policy that blocks injected scripts works on the local production build, but it is NOT live yet: the website sends no CSP (SEC-03). It becomes effective with F-01."),
"WEB-16": ("D", "Local production build: all 23 prerendered pages 200; the only console errors were the deliberate 404 and wrong-password tests (L: website-browser-checks.txt). Live 11 Nov: every page tested answers and renders, with all footer links present (S: live-03, live-04, live-08)."),
"PERF-06": ("D", "C: 2 s shared micro-cache and Cache-Control on fixtures, leagues, teams and search (30 s on news); live updates pushed over Socket.IO as patches. Live 11 Nov: /api/v1/leagues answers 'Cache-Control: public, max-age=2, stale-while-revalidate=15'."),
"SEC-24": ("O", "Owner: put Cloudflare or similar in front. Live 11 Nov: DNS points straight at the server's own IP; there is no CDN or WAF."),
# ── SEO / website ──────────────────────────────────────────────────────────
"SEO-01": ("F", f"Live 11 Nov: every URL returns the same 5,583-byte dev-server shell. No prerendered HTML is served; the local dist/ has it, but it is not deployed. Fix F-01, then confirm in Search Console URL Inspection. {LIVE} §6."),
"SEO-02": ("F", f"Live: every URL carries the home page title in its HTML; the per-page prerendered titles are not deployed. Fix F-01. {LIVE} §6."),
"SEO-04": ("F", f"Live: no page has a canonical tag in its HTML (index.html has none by design; prerendered pages add it). Fix F-01. {LIVE} §6."),
"SEO-05": ("D", f"Live 11 Nov: /robots.txt 200, blocks /admin, names the sitemap. The sitemap it names fails (SEO-06). {LIVE} §5."),
"SEO-06": ("F", f"Live: /sitemap.xml returns the app page (text/html), not XML. The built sitemap (dist/sitemap.xml, 112 URLs) is not deployed. Fix F-01, then submit in GSC and Bing. S: live-09; {LIVE} §5."),
"SEO-09": ("F", f"Live: unknown URLs (/nope-404-test) answer 200 — a soft 404. The 'Page not found' page renders, but with status 200. Fix F-01. S: live-08; {LIVE} §6."),
"SEO-10": ("F", f"Live: http → https works. www.goalstream.pro fails the TLS handshake (see SEC-01), so www → apex cannot happen. The trailing-slash rule is not live either. Fix F-01. {LIVE} §7."),
"SEO-16": ("R", f"Live 11 Nov: /.well-known/assetlinks.json served (com.goalstream.app, upload-key SHA-256). Remaining: Play signing key SHA-256 after enrolment, and in-app routing of incoming links. {LIVE} §5."),
"WEB-12": ("F", "Live: the custom 'Page not found' page renders with safe navigation (S: live-08), but with HTTP 200 instead of 404. API errors answer JSON with no stack trace. Fix F-01."),
"WEB-13": ("D", "Live 11 Nov: deep paths (/match/…, /privacy, /delete-account) answer and render in a fresh browser profile (S: live-03, live-04). Locally: prerendered pages and SPA fallback (deploy/site.caddy)."),
"WEB-19": ("D", "Live 11 Nov: footer shows About, Contact, Privacy, Terms, Cookies, Copyright & takedown, Disclaimer, Delete account (S: live-08). Earlier: S: web-03."),
"LEG-01": ("R", "Live 11 Nov: /privacy renders signed out (S: live-03). Earlier: S: web-04, web-04b (operator, data, purposes and lawful basis, recipients, transfers, retention, rights, children, security). Owner/legal: read-through, and set VITE_LEGAL_OPERATOR / address."),
"LEG-07": ("D", "Live 11 Nov: /delete-account renders signed out (S: live-04). Earlier: S: web-11. Used as the Play 'Delete account URL'."),
"UAT-01": ("D", "Live 11 Nov: home loads with live data in a fresh browser profile (S: live-01). Earlier: no console errors except deliberate tests (L: website-browser-checks.txt); fresh app install (S: android-01)."),
# ── PWA ────────────────────────────────────────────────────────────────────
"PWA-01": ("D", f"Live 11 Nov: /manifest.webmanifest 200 application/manifest+json; icons 192/512 and apple-touch-icon 200. {LIVE} §5."),
"PWA-02": ("F", "Live: no service worker is registered. src/lib/pwa.ts registers it only in production builds (import.meta.env.PROD), and the live site is the development build. Fix F-01."),
"PWA-03": ("F", "/offline.html is served (200), but with no service worker it is never shown when offline. Locally it works (S: web-14). Fix F-01."),
"PWA-08": ("F", f"Live /sw.js is not stamped (const BUILD = '__BUILD__'), so the update flow is inactive. Fix F-01. {LIVE} §5."),
# ── Performance ────────────────────────────────────────────────────────────
"PERF-01": ("O", "Needs PageSpeed/CrUX on the production domain. Measure only after F-01; the dev build now served will not meet the thresholds."),
"PERF-02": ("F", "Local production build passes (126 KB gzip first load, budget 160 — L: bundle-budget.txt). LIVE: the dev server ships unbundled, unminified modules (/@vite/client 182 KB, /@react-refresh 112 KB, one request per source file) with no compression. Fix F-01."),
"PERF-04": ("F", "Live: every response has Cache-Control: no-cache and there are no hashed assets; the 1-year immutable /assets rule in site.caddy is not running. Fix F-01; CDN: owner."),
"PERF-05": ("F", f"Live: no gzip, br or zstd on website or API responses (content-encoding: none). HTTP/3 is offered (Alt-Svc h3). The running Caddy config lacks the 'encode zstd gzip' that the repo Caddyfile has. Fix F-01. {LIVE} §8."),
"PERF-07": ("R", "Passed on a local production build: 300 req/s plus 1,000 sockets, p95 90 ms, p99 149 ms, 0 errors (L: loadtest-target-3x.txt); capacity 499 req/s (L: loadtest-capacity-closed-loop.txt). Gate 6 needs the PRODUCTION result. Repeat on the production server after F-01; the dev server now serving the website is much slower."),
"PERF-10": ("R", "Live 11 Nov: GET https://api.goalstream.pro/api/health → {\"ok\":true,\"version\":\"1.1.0\",\"uptime_s\":595600} (about 6.9 days up). Owner: point an uptime service and status page at it."),
"MON-06": ("R", "Health endpoint live and answering (see PERF-10). Owner: multi-region uptime monitor and status page."),
# ── DevOps / DNS ───────────────────────────────────────────────────────────
"API-04": ("R", "C: .github/workflows/ci.yml in ftb_be, ftb_fe, ftb_app (tests, audit, build, signed release on tag). Owner: add secrets. NOTE: the website's server update script (ftb_fe/deploy/update.sh) restarts the dev server instead of building and serving dist/. Change it as part of F-01."),
"API-08": ("F", f"Live 11 Nov: SPF 'v=spf1 mx -all' and DMARC p=quarantine present; MX is mail.goalstream.tech. FAIL: no CAA record on goalstream.pro or api.goalstream.pro (pentest findings #4, #5); DNSSEC not enabled (no AD flag). Fix F-04. Registrar lock and auto-renew: owner. {LIVE} §10."),
# ── Handover / launch ──────────────────────────────────────────────────────
"HND-01": ("R", "ftb_be and ftb_fe are on private GitHub repos (personal account, branch main) with README and build instructions. Owner: transfer them to the owner's organisation. ftb_app is still not under version control; create its repository."),
"LCH-08": ("O", "Owner: T-1 and T-1h. build-report/live_checks.sh is the scripted part of the smoke test. Its 11 Nov run FAILS (F-01…F-04); it must show no [FAIL] lines on launch day."),
"SCP-05": ("O", "Dev (local) and production exist; there is no staging server. Owner: create staging with its own DB, keys and storage. A staging deploy would have caught F-01 (the dev server in production) before the public saw it."),
}

# The fixes the F rows point to (Section 3 of the report).
FIXES = [
 ("F-01", "Critical", "Serve the production build, not the Vite dev server",
  "The public website is `vite` in development mode (a pm2-managed process running as the root user), proxied by a hand-made Caddy config. deploy/Caddyfile and site.caddy were never installed.",
  [ "On the server, move the site out of the root user's home folder (the caddy user cannot read it): e.g. /srv/goalstream/ftb_fe, owned by a normal user.",
    "<code>npm ci &amp;&amp; npm run build</code> (vite build + prerender; VITE_API_URL=https://api.goalstream.pro in .env).",
    "<code>sudo bash deploy/deploy-caddy.sh --dist /srv/goalstream/ftb_fe/dist</code> (checks only), then the same with <code>--apply</code>. It backs up the running config, validates, reloads, tests and rolls back by itself on failure.",
    "Stop and remove the website's dev-server process in pm2 (<code>pm2 stop</code>, <code>pm2 delete</code>, <code>pm2 save</code>; its name is in deploy/update.sh): it is no longer needed.",
    "Change ftb_fe/deploy/update.sh to <code>git pull → npm ci → npm run build</code>, with no pm2 restart; Caddy serves dist/ directly.",
    "Re-run <code>build-report/live_checks.sh</code>: sections 1, 3, 4, 5, 6, 7 (www) and 8 must show no [FAIL]." ],
  "Pentest #1, #2, #3, #7 · SEC-01, SEC-02 (web), SEC-03, SEC-15, SEC-16, SEO-01, SEO-02, SEO-04, SEO-06, SEO-09, SEO-10, WEB-12, PWA-02, PWA-03, PWA-08, PERF-02, PERF-04, PERF-05 · Gate 2"),
 ("F-02", "High", "HSTS on the API",
  "server.ts sends HSTS only when TRUST_PROXY=true. Caddy on the same machine terminates TLS, so production never sends it.",
  [ "Simplest, with no code change: in deploy/Caddyfile, inside the <code>api.goalstream.pro</code> block, add <code>header Strict-Transport-Security \"max-age=31536000\"</code>, then re-run deploy-caddy.sh --apply.",
    "Or set TRUST_PROXY=true in the server's ftb_be/.env and reload the API with <code>pm2 reload &lt;api process&gt; --update-env</code>. This is safe because port 3000 cannot be reached from outside (nmap)." ],
  "Pentest #6 · SEC-02 (API)"),
 ("F-03", "High", "www.goalstream.pro has no working HTTPS",
  "DNS sends www to the server, but the running Caddy config has no www site, so the TLS handshake fails with 'internal error'.",
  [ "Fixed by F-01: the repo Caddyfile has <code>www.goalstream.pro { redir https://goalstream.pro{uri} permanent }</code>, and Caddy obtains the certificate itself. deploy-caddy.sh tests it." ],
  "SEC-01, SEO-10"),
 ("F-04", "Low", "No CAA DNS record",
  "No CAA record exists, so any public CA may issue certificates for goalstream.pro.",
  [ "At the DNS host (Hostinger), add for goalstream.pro (subdomains inherit it): <code>0 issue \"letsencrypt.org\"</code>, <code>0 issue \"sectigo.com\"</code> (ZeroSSL, Caddy's fallback CA) and <code>0 iodef \"mailto:security@goalstream.pro\"</code>.",
    "Also: enable DNSSEC if Hostinger offers it, and turn on registrar lock and auto-renew." ],
  "Pentest #4, #5 · API-08"),
 ("F-05", "Medium", "Re-run the pentest and re-sign",
  "The pentest shows 7 Open and 0 Fixed. Under the checklist's regression rule, every item verified before a change must be re-tested after it.",
  [ "After F-01…F-04, run the retest commands in Section 3.1 (each must give the expected result), then <code>build-report/live_checks.sh</code> (no [FAIL] lines).",
    "Re-run the same pentest profile (subfinder, httpx, katana, nmap, nuclei, testssl). Expected: 0 open findings.",
    "Attach both outputs to this report, set the Fail rows to Done, and re-sign SEC-22." ],
  "Regression rule · LCH-08 · Gate 5"),
]

# Triage of the 31 Oct pentest (what each finding really is).
SCAN = [
 ("#1", "MEDIUM", "GitHub workflow disclosure — /.github/workflows/ci.yml",
  "Confirmed. The file has no secrets: only the public API URL and the build steps (reviewed; S: live-06). The pentest's 'contains sensitive information' is wrong. It is a symptom of F-01: the whole source tree is public, which the pentest only partly saw.",
  "High (root cause F-01)", "F-01", "SEC-15"),
 ("#2", "LOW", "package-lock.json disclosure", "Confirmed (every dependency and version).", "Low (part of F-01)", "F-01", "SEC-15, SEC-16"),
 ("#3", "LOW", "package.json disclosure", "Confirmed (935 B; S: live-07).", "Low (part of F-01)", "F-01", "SEC-15, SEC-16"),
 ("#4", "LOW", "TLS: DNS_CAArecord — api.goalstream.pro",
  "Confirmed: no CAA record. The pentest's AI-written text for this finding describes HSTS, which is wrong; the real issue is the missing CAA record.", "Low", "F-04", "API-08"),
 ("#5", "LOW", "TLS: DNS_CAArecord — goalstream.pro", "As #4.", "Low", "F-04", "API-08"),
 ("#6", "LOW", "TLS: HSTS not offered — api.goalstream.pro", "Confirmed. The code adds HSTS only with TRUST_PROXY=true.", "Low–Medium", "F-02", "SEC-02"),
 ("#7", "LOW", "TLS: HSTS not offered — goalstream.pro",
  "Confirmed. All the website's security headers are missing, not only HSTS (CSP, nosniff, frame options, Permissions-Policy).", "Medium (part of F-01)", "F-01", "SEC-02, SEC-03"),
]

# How to prove each pentest finding is closed (run after the fixes; anyone can run these).
RETEST = {
 "#1": ("curl -s -o /dev/null -w '%{http_code}' https://goalstream.pro/.github/workflows/ci.yml", "404"),
 "#2": ("curl -s -o /dev/null -w '%{http_code}' https://goalstream.pro/package-lock.json", "404"),
 "#3": ("curl -s -o /dev/null -w '%{http_code}' https://goalstream.pro/package.json", "404"),
 "#4": ("dig +short CAA api.goalstream.pro", "the CAA records of F-04 (inherited)"),
 "#5": ("dig +short CAA goalstream.pro", "0 issue \"letsencrypt.org\" …"),
 "#6": ("curl -sI https://api.goalstream.pro/ | grep -i strict-transport", "Strict-Transport-Security: max-age=31536000"),
 "#7": ("curl -sI https://goalstream.pro/ | grep -i strict-transport", "Strict-Transport-Security: max-age=31536000"),
}

# The shortest route from today to GO, in order.
PATH_TO_GO = [
 ("Developer", "F-01…F-04: deploy the production build and Caddy config, add API HSTS and CAA records. About half a day, plus DNS propagation."),
 ("Developer", "F-05: retest (Section 3.1 commands, live_checks.sh), re-run the pentest, attach the outputs. All Fail rows and Gate 2 close."),
 ("Product owner", "Gate 1 / SCP-01: decide on streams and obtain or record the licences (Section 2). This is the largest launch risk."),
 ("Product owner", "Store and accounts: Play developer account, Play App Signing and keystore vault, reviewer account, Data safety form, internal testing (GP-*, AND-05, HND-02/03)."),
 ("Owner + developer", "Operations: staging server, rollback rehearsal (Gate 7), uptime monitor, on-call rota, production load test (Gate 6)."),
 ("All leads", "Production smoke test (LCH-08), Go / No-Go meeting and the sign-off table (Section 11)."),
]

# Found on 11 Nov, beyond the pentest.
EXTRA = [
 "The public website runs in development mode (<code>MODE: development</code>, <code>/@vite/client</code>, <code>/@react-refresh</code>). The pentest's crawler listed <code>/src/main.tsx</code> and <code>/@vite/client</code> but did not flag them.",
 "No prerendered pages, no XML sitemap, soft 404s, no service worker, no compression, no long-term caching (the SEO, PWA and PERF Fails).",
 "www.goalstream.pro fails the TLS handshake.",
 "The website process runs as the root user.",
 "Good news, re-verified: the API has its full header set; CORS refuses foreign origins; .env and .git are not reachable on either host; MySQL and the API port are not exposed (nmap); the certificate is valid to 22 Jan 2027 with TLS 1.2/1.3 only; SPF and DMARC are published; dependency audits are clean.",
]
