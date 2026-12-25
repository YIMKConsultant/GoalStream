#!/usr/bin/env bash
# Read-only checks against the LIVE production site and API (GET/HEAD only,
# no load, no exploit payloads). Re-run after every deploy (checklist
# regression rule) and compare with the previous log:
#
#   bash launch-evidence/build-report/live_checks.sh > launch-evidence/logs/live-production-checks-$(date +%F).txt
#
# For files that should NOT be public, only the status code and size are
# printed, never the content.
SITE=https://goalstream.pro
API=https://api.goalstream.pro
UA="Mozilla/5.0 (GoalStream launch-evidence check)"
c() { curl -sS -A "$UA" --max-time 20 "$@" 2>&1; }

echo "GoalStream — live production checks"
echo "Run at: $(date -u '+%Y-%m-%d %H:%M UTC')   Site: $SITE   API: $API"
echo

echo "== 1. Website response headers (SEC-02, SEC-03, PERF-04) =="
c -I "$SITE/" | tr -d '\r' | grep -v '^Date:'
for h in Strict-Transport-Security Content-Security-Policy X-Content-Type-Options X-Frame-Options Permissions-Policy Referrer-Policy; do
  if c -I "$SITE/" | grep -qi "^$h:"; then echo "  [PASS] $h present"; else echo "  [FAIL] $h missing"; fi
done
echo

echo "== 2. API response headers (SEC-02, SEC-03) =="
c -I "$API/" | tr -d '\r' | grep -v '^Date:'
c -I "$API/" | grep -qi '^Strict-Transport-Security:' && echo "  [PASS] HSTS present" || echo "  [FAIL] HSTS missing"
echo

echo "== 3. Is the website a production build? (Gate 2, SEC-15, PERF-02) =="
home="$(c "$SITE/")"
echo "$home" | grep -q '/@vite/client' && echo "  [FAIL] home page loads /@vite/client and /@react-refresh — this is the Vite DEVELOPMENT server" || echo "  [PASS] no dev-server scripts in the home page"
mode="$(c "$SITE/src/lib/config.ts" | grep -o '"MODE": "[a-z]*"' | head -1)"
[ -n "$mode" ] && echo "  [FAIL] /src/lib/config.ts is served, with $mode" || echo "  [PASS] /src/lib/config.ts not served"
echo

echo "== 4. Files that must not be public (SEC-15, SEC-16; scan findings 1-3) — status and size only =="
for p in /.github/workflows/ci.yml /package.json /package-lock.json /src/main.tsx /src/lib/config.ts /vite.config.ts \
         /tsconfig.json /deploy/site.caddy /scripts/prerender.mjs /node_modules/.package-lock.json /node_modules/vite/package.json \
         /.env /.env.example /.git/HEAD /.git/config; do
  r=$(c -o /dev/null -w "%{http_code} %{size_download}B" "$SITE$p")
  case "$r" in 200*) v=FAIL ;; *) v=PASS ;; esac
  printf "  [%s] %-36s %s\n" "$v" "$p" "$r"
done
for p in /package.json /.github/workflows/ci.yml /.env /.git/HEAD /openapi.yaml /server.ts /backups/ /data/; do
  r=$(c -o /dev/null -w "%{http_code} %{size_download}B" "$API$p")
  case "$r" in 200*) v=FAIL ;; *) v=PASS ;; esac
  printf "  [%s] API %-32s %s\n" "$v" "$p" "$r"
done
echo

echo "== 5. Public files that must exist (SEO-05/06, PWA-01, SEC-23, GP-24) =="
for p in /robots.txt /sitemap.xml /manifest.webmanifest /sw.js /offline.html /.well-known/security.txt /.well-known/assetlinks.json /og-image.jpg /favicon.ico /icon-192.png /icon-512.png /apple-touch-icon.png; do
  printf "  %-30s %s\n" "$p" "$(c -o /dev/null -w '%{http_code} %{size_download}B %{content_type}' "$SITE$p")"
done
ct="$(c -o /dev/null -w '%{content_type}' "$SITE/sitemap.xml")"
case "$ct" in *xml*) echo "  [PASS] sitemap.xml is XML" ;; *) echo "  [FAIL] sitemap.xml answers with '$ct' (the app page), not a sitemap" ;; esac
c "$SITE/sw.js" | grep -q "const BUILD = '__BUILD__'" && echo "  [FAIL] sw.js is not stamped with a build id (no production build)" || echo "  [PASS] sw.js stamped"
echo

echo "== 6. Pages, prerendering and status codes (SEO-01/02/04/09, WEB-12) =="
for p in / /privacy /terms /cookies /copyright /disclaimer /contact /about /delete-account /app /nope-404-test /match/999999999; do
  out="$(c -w '\n%{http_code} %{size_download}' "$SITE$p")"
  meta="$(echo "$out" | tail -1)"
  title="$(echo "$out" | grep -o '<title>[^<]*' | head -1 | sed 's/<title>//')"
  canon="$(echo "$out" | grep -c 'rel="canonical"')"
  printf "  %-18s %-12s canonical:%s  title: %s\n" "$p" "$meta" "$canon" "$title"
done
code="$(c -o /dev/null -w '%{http_code}' "$SITE/nope-404-test")"
[ "$code" = 404 ] && echo "  [PASS] unknown page returns 404" || echo "  [FAIL] unknown page returns $code (soft 404)"
echo

echo "== 7. HTTPS, redirects, www, TLS (SEC-01, SEO-10) =="
echo "  http://goalstream.pro/      -> $(c -o /dev/null -w '%{http_code} %{redirect_url}' http://goalstream.pro/)"
echo "  http://api.goalstream.pro/  -> $(c -o /dev/null -w '%{http_code} %{redirect_url}' http://api.goalstream.pro/)"
echo "  https://www.goalstream.pro/ -> $(c -o /dev/null -w '%{http_code} %{redirect_url}' https://www.goalstream.pro/ | tail -1)"
if command -v openssl >/dev/null; then
  echo | openssl s_client -connect goalstream.pro:443 -servername goalstream.pro 2>/dev/null | openssl x509 -noout -issuer -subject -enddate | sed 's/^/  cert /'
  for v in tls1 tls1_1 tls1_2 tls1_3; do
    echo | openssl s_client -connect goalstream.pro:443 -servername goalstream.pro -$v 2>&1 | grep -q 'Cipher is (NONE)\|alert\|wrong version\|no protocols' && r=refused || r=accepted
    echo "  $v: $r"
  done
  echo | openssl s_client -connect www.goalstream.pro:443 -servername www.goalstream.pro 2>&1 | grep -q 'alert internal error' && echo "  [FAIL] www.goalstream.pro: TLS handshake fails (no certificate / no site block)" || echo "  [PASS] www.goalstream.pro TLS handshake"
fi
echo

echo "== 8. Compression (PERF-05) =="
for u in "$SITE/@vite/client" "$SITE/" "$API/api/v1/leagues"; do
  enc="$(c -o /dev/null -D - -H 'Accept-Encoding: gzip, br, zstd' "$u" | tr -d '\r' | grep -i '^content-encoding:' | cut -d' ' -f2)"
  printf "  %-42s content-encoding: %s\n" "$u" "${enc:-none}"
done
echo

echo "== 9. API behaviour (SEC-05, SEC-16, PERF-10, MON-06) =="
echo "  /api/health        $(c "$API/api/health")"
echo "  /api/v1/health     $(c -o /dev/null -w '%{http_code}' "$API/api/v1/health")"
echo "  /api/nope          $(c -w ' (%{http_code})' "$API/api/nope")"
acao="$(c -I -H 'Origin: https://evil.example' "$API/api/health" | grep -i '^access-control-allow-origin')"
[ -z "$acao" ] && echo "  [PASS] foreign Origin gets no Access-Control-Allow-Origin" || echo "  [FAIL] foreign Origin allowed: $acao"
echo "  preflight from foreign Origin -> $(c -o /dev/null -w '%{http_code}' -X OPTIONS -H 'Origin: https://evil.example' -H 'Access-Control-Request-Method: POST' "$API/api/auth/login")"
echo "  allowed Origin  -> $(c -I -H 'Origin: https://goalstream.pro' "$API/api/health" | grep -i '^access-control-allow-origin' | tr -d '\r')"
echo

echo "== 10. DNS (API-08; scan findings 4-5) =="
for q in "goalstream.pro CAA" "api.goalstream.pro CAA" "goalstream.pro TXT" "_dmarc.goalstream.pro TXT" "goalstream.pro MX" "goalstream.pro A" "www.goalstream.pro CNAME"; do
  set -- $q
  ans="$(c "https://dns.google/resolve?name=$1&type=$2" | grep -o '"Answer":\[[^]]*\]' | grep -o '"data":"[^"]*"' | sed 's/"data"://' | tr '\n' ' ')"
  ad="$(c "https://dns.google/resolve?name=$1&type=$2" | grep -o '"AD":[a-z]*')"
  # Never print the server's address: the evidence is shared outside the team.
  [ "$2" = A ] && [ -n "$ans" ] && ans='"<server IP>" (present)'
  printf "  %-26s %-5s %s\n" "$1" "$2" "${ans:-(none)}"
done
echo "  DNSSEC validated (AD flag): $(c 'https://dns.google/resolve?name=goalstream.pro&type=A' | grep -o '"AD":[a-z]*')"
echo

echo "== 11. Store listing =="
echo "  Google Play com.goalstream.app -> HTTP $(c -o /dev/null -w '%{http_code}' 'https://play.google.com/store/apps/details?id=com.goalstream.app')  (404 = not published yet)"
