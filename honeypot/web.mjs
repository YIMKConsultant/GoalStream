/**
 * The honeypot's web persona: a neglected Ubuntu 22.04 server running
 * Apache 2.4.52 with WordPress 6.4.3 at the root and phpMyAdmin 5.1.1 under
 * /phpmyadmin/. Every detail tells the same story, because attackers' tools
 * judge by fingerprints rather than looks:
 *
 *   - Apache's own headers and error pages; WordPress's headers (the 1984
 *     Expires header, wordpress_test_cookie, the api.w.org Link), cookies,
 *     error messages and REST routes; phpMyAdmin's cookies and mysqli error
 *   - the usual WordPress attack surface answers like the real thing:
 *     /wp-json/wp/v2/users and ?author=1 reveal the user "admin",
 *     xmlrpc.php accepts wp.getUsersBlogs / system.multicall brute force
 *   - only one database tool is installed (phpMyAdmin), like a real box
 *   - unknown addresses get WordPress's themed 404, as with pretty permalinks
 *
 * Pure functions only: honeypot.mjs records and delays; this decides what to
 * answer. Anything taken from the request is HTML-escaped before it is shown.
 */
import crypto from 'node:crypto';

export const STACK = {
  apache: 'Apache/2.4.52 (Ubuntu)',
  wp: '6.4.3',
  pma: '5.1.1deb5ubuntu1',
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]));
/** The Host header, only if it is a plain host[:port] — never echo anything else. */
export const safeHost = (h, fallback) => (/^[a-z0-9.-]{1,100}(:\d{1,5})?$/i.test(String(h ?? '')) ? String(h).toLowerCase() : fallback);
const rid = (n) => crypto.randomBytes(n).toString('hex');

// ── Building blocks ──────────────────────────────────────────────────────────

const apacheError = (status, title, message, host) => `<!DOCTYPE HTML PUBLIC "-//IETF//DTD HTML 2.0//EN">
<html><head>
<title>${status} ${title}</title>
</head><body>
<h1>${title}</h1>
<p>${message}</p>
<hr>
<address>${STACK.apache} Server at ${esc(host.split(':')[0])} Port 80</address>
</body></html>
`;

function wpHead(base, title, extra = '') {
  return `<!DOCTYPE html>
<html lang="en-US">
<head>
	<meta charset="UTF-8" />
	<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name='robots' content='max-image-preview:large' />
<title>${title}</title>
<link rel="alternate" type="application/rss+xml" title="Feed" href="${base}/feed/" />
<link rel='stylesheet' id='wp-block-library-css' href='${base}/wp-includes/css/dist/block-library/style.min.css?ver=${STACK.wp}' media='all' />
<link rel='stylesheet' id='twentytwentyfour-style-css' href='${base}/wp-content/themes/twentytwentyfour/style.css?ver=1.0' media='all' />
<link rel="https://api.w.org/" href="${base}/wp-json/" />
<link rel="EditURI" type="application/rsd+xml" title="RSD" href="${base}/xmlrpc.php?rsd" />
<meta name="generator" content="WordPress ${STACK.wp}" />
${extra}</head>
`;
}

function wpPage(base, site, title, main) {
  return `${wpHead(base, title)}
<body class="home blog wp-embed-responsive">
<div class="wp-site-blocks">
<header class="wp-block-template-part">
	<div class="site-header"><p class="wp-block-site-title"><a href="${base}" rel="home">${esc(site)}</a></p>
	<nav class="wp-block-navigation"><a href="${base}/sample-page/">Sample Page</a></nav></div>
</header>
<main class="wp-block-group">
${main}
</main>
<footer class="wp-block-template-part"><p class="has-small-font-size">Designed with <a href="https://wordpress.org" rel="nofollow">WordPress</a></p></footer>
</div>
</body>
</html>
`;
}

const helloWorld = (base) => `	<article class="post-1 post type-post status-publish format-standard hentry category-uncategorized">
		<h2 class="wp-block-post-title"><a href="${base}/2023/03/14/hello-world/">Hello world!</a></h2>
		<div class="wp-block-post-date"><time datetime="2023-03-14T09:12:44+00:00">March 14, 2023</time></div>
		<div class="entry-content wp-block-post-content"><p>Welcome to WordPress. This is your first post. Edit or delete it, then start writing!</p></div>
	</article>`;

function wpLogin(base, site, error = '') {
  return `<!DOCTYPE html>
	<html lang="en-US">
	<head>
	<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
	<title>Log In &lsaquo; ${esc(site)} &#8212; WordPress</title>
	<meta name='robots' content='max-image-preview:large, noindex, noarchive' />
<link rel='stylesheet' id='dashicons-css' href='${base}/wp-includes/css/dashicons.min.css?ver=${STACK.wp}' media='all' />
<link rel='stylesheet' id='buttons-css' href='${base}/wp-includes/css/buttons.min.css?ver=${STACK.wp}' media='all' />
<link rel='stylesheet' id='forms-css' href='${base}/wp-admin/css/forms.min.css?ver=${STACK.wp}' media='all' />
<link rel='stylesheet' id='l10n-css' href='${base}/wp-admin/css/l10n.min.css?ver=${STACK.wp}' media='all' />
<link rel='stylesheet' id='login-css' href='${base}/wp-admin/css/login.min.css?ver=${STACK.wp}' media='all' />
	<meta name='referrer' content='strict-origin-when-cross-origin' />
		<meta name="viewport" content="width=device-width" />
		</head>
	<body class="login no-js login-action-login wp-core-ui  locale-en-us">
	<script type="text/javascript">
/* <![CDATA[ */
document.body.className = document.body.className.replace('no-js','js');
/* ]]> */
</script>
				<h1 class="screen-reader-text">Log In</h1>
			<div id="login">
		<h1><a href="https://wordpress.org/">Powered by WordPress</a></h1>
	${error ? `<div id="login_error" class="notice notice-error">	${error}<br />\n</div>` : ''}
		<form name="loginform" id="loginform" action="${base}/wp-login.php" method="post">
			<p>
				<label for="user_login">Username or Email Address</label>
				<input type="text" name="log" id="user_login" class="input" value="" size="20" autocapitalize="off" autocomplete="username" required="required" />
			</p>

			<div class="user-pass-wrap">
				<label for="user_pass">Password</label>
				<div class="wp-pwd">
					<input type="password" name="pwd" id="user_pass" class="input password-input" value="" size="20" autocomplete="current-password" spellcheck="false" required="required" />
					<button type="button" class="button button-secondary wp-hide-pw hide-if-no-js" data-toggle="0" aria-label="Show password">
						<span class="dashicons dashicons-visibility" aria-hidden="true"></span>
					</button>
				</div>
			</div>
						<p class="forgetmenot"><input name="rememberme" type="checkbox" id="rememberme" value="forever"  /> <label for="rememberme">Remember Me</label></p>
			<p class="submit">
				<input type="submit" name="wp-submit" id="wp-submit" class="button button-primary button-large" value="Log In" />
									<input type="hidden" name="redirect_to" value="${base}/wp-admin/" />
									<input type="hidden" name="testcookie" value="1" />
			</p>
		</form>

					<p id="nav">
				<a href="${base}/wp-login.php?action=lostpassword">Lost your password?</a>			</p>
					<p id="backtoblog">
			<a href="${base}/">&larr; Go to ${esc(site)}</a>		</p>
				</div>
	</body>
	</html>
	`;
}

/** WordPress's own messages for a failed login. Only "admin" exists. */
export function wpLoginError(base, user, pass) {
  const u = String(user ?? '').trim();
  if (!u && !pass) return '<strong>Error:</strong> The username field is empty.<br />\n<strong>Error:</strong> The password field is empty.';
  if (!u) return '<strong>Error:</strong> The username field is empty.';
  if (!pass) return '<strong>Error:</strong> The password field is empty.';
  if (u.includes('@')) {
    return /^admin@/i.test(u)
      ? `<strong>Error:</strong> The password you entered for the email address <strong>${esc(u)}</strong> is incorrect. <a href="${base}/wp-login.php?action=lostpassword">Lost your password?</a>`
      : '<strong>Error:</strong> Unknown email address. Check again or try your username.';
  }
  return u.toLowerCase() === 'admin'
    ? `<strong>Error:</strong> The password you entered for the username <strong>${esc(u)}</strong> is incorrect. <a href="${base}/wp-login.php?action=lostpassword">Lost your password?</a>`
    : `<strong>Error:</strong> The username <strong>${esc(u)}</strong> is not registered on this site. If you are unsure of your username, try your email address instead.`;
}

function pmaLogin(base, error = '') {
  const token = rid(16);
  return `<!DOCTYPE HTML>
<html lang="en" dir="ltr">
<head>
  <meta charset="utf-8">
  <meta name="referrer" content="no-referrer">
  <meta name="robots" content="noindex,nofollow">
  <meta http-equiv="X-UA-Compatible" content="IE=Edge">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style id="cfs-style">html{display: none;}</style>
  <link rel="icon" href="favicon.ico" type="image/x-icon">
  <link rel="shortcut icon" href="favicon.ico" type="image/x-icon">
  <link rel="stylesheet" type="text/css" href="./themes/pmahomme/jquery/jquery-ui.css">
  <link rel="stylesheet" type="text/css" href="js/vendor/codemirror/lib/codemirror.css?v=${STACK.pma}">
  <link rel="stylesheet" type="text/css" href="./themes/pmahomme/css/theme.css?v=${STACK.pma}">
  <title>phpMyAdmin</title>
    <script data-cfasync="false" type="text/javascript" src="js/vendor/jquery/jquery.min.js?v=${STACK.pma}"></script>
    <script data-cfasync="false" type="text/javascript" src="js/messages.php?l=en&v=${STACK.pma}"></script>
</head>
<body id="loginform">
<div id="page_content">
<div class="container">
<a href="./url.php?url=https%3A%2F%2Fwww.phpmyadmin.net%2F" target="_blank" rel="noopener noreferrer" class="logo">
  <img src="./themes/pmahomme/img/logo_right.png" id="imLogo" name="imLogo" alt="phpMyAdmin" border="0">
</a>
<h1>Welcome to <bdo dir="ltr" lang="en">phpMyAdmin</bdo></h1>
<noscript><div class="alert alert-danger" role="alert">Javascript must be enabled past this point!</div></noscript>
<div class="hide" id="js-https-mismatch"><div class="alert alert-danger" role="alert">There is a mismatch between HTTPS indicated on the server and client.</div></div>
${error ? `<div class="alert alert-danger" role="alert"><img src="themes/dot.gif" title="" alt="" class="icon ic_s_error"> ${error}</div>\n` : ''}<div class="card mb-4">
<div class="card-header">Language</div>
<div class="card-body">
<form method="get" action="index.php" class="disableAjax">
<input type="hidden" name="token" value="${token}">
<select name="lang" class="autosubmit" lang="en" dir="ltr" id="languageSelect"><option value="en" selected="selected">English</option></select>
</form>
</div></div>
<form method="post" id="login_form" action="index.php" name="login_form" class="disableAjax hide js-show">
<fieldset class="pma-fieldset">
<legend><input type="hidden" name="set_session" value="${rid(16)}">Log in</legend>
<div class="item">
<label for="input_username">Username:</label>
<input type="text" name="pma_username" id="input_username" value="" size="24" class="textfield" autocomplete="username">
</div>
<div class="item">
<label for="input_password">Password:</label>
<input type="password" name="pma_password" id="input_password" value="" size="24" class="textfield" autocomplete="current-password">
</div>
<input type="hidden" name="server" value="1">
</fieldset><fieldset class="pma-fieldset tblFooters">
<input class="btn btn-primary" value="Go" type="submit" id="input_go">
<input type="hidden" name="route" value="/">
<input type="hidden" name="token" value="${token}">
</fieldset>
</form>
</div></div>
</body>
</html>
`;
}

/** The mysqli error phpMyAdmin shows for a bad login. */
export const pmaLoginError = (user) =>
  `mysqli::real_connect(): (HY000/1045): Access denied for user '${esc(String(user ?? '').slice(0, 80))}'@'localhost' (using password: YES)`;

// Stylesheets the pages above link to: enough for a browser to render them the way the real products look.
const CSS = {
  login: 'body{background:#f0f0f1;min-width:0;color:#3c434a;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Oxygen-Sans,Ubuntu,Cantarell,"Helvetica Neue",sans-serif;font-size:13px;line-height:1.4;margin:0}#login{width:320px;padding:5% 0 0;margin:auto}.login h1{text-align:center}.login h1 a{background:#1d2327;border-radius:50%;width:84px;height:84px;display:block;margin:0 auto 25px;text-indent:-9999px;overflow:hidden}.login form{margin-top:20px;margin-left:0;padding:26px 24px;font-weight:400;overflow:hidden;background:#fff;border:1px solid #c3c4c7;box-shadow:0 1px 3px rgba(0,0,0,.04)}.login label{font-size:14px;line-height:1.5;display:inline-block;margin-bottom:3px}.login form .input{font-size:24px;line-height:1.33333333;width:100%;border-width:.0625rem;padding:.1875rem .3125rem;margin:0 6px 16px 0;min-height:40px;max-height:none;box-sizing:border-box;border:1px solid #8c8f94;border-radius:4px}.wp-pwd{position:relative}.wp-hide-pw{display:none}.login .button-primary{float:right;background:#2271b1;border:1px solid #2271b1;color:#fff;border-radius:3px;padding:0 12px;min-height:32px;font-size:13px;cursor:pointer}.login .forgetmenot{float:left;margin:0}.login #nav,.login #backtoblog{font-size:13px;padding:0 24px;margin:24px 0 0}.login #nav a,.login #backtoblog a{color:#50575e;text-decoration:none}#login_error{border-left:4px solid #d63638;padding:12px;margin-top:20px;background:#fff;box-shadow:0 1px 1px 0 rgba(0,0,0,.1)}.screen-reader-text{position:absolute;clip:rect(1px,1px,1px,1px);height:1px;width:1px;overflow:hidden}.submit{margin:0}',
  pma: 'html{display:block!important}body#loginform{background:#fff;font-family:sans-serif;font-size:82%;margin:0}#loginform .container{max-width:500px;margin:1em auto;text-align:center}#loginform h1{font-size:1.6em;font-weight:400;color:#235a81}.card{border:1px solid #aaa;border-radius:4px;margin:1em 0;text-align:left}.card-header{background:#e5e5e5;padding:.5em 1em;border-bottom:1px solid #aaa}.card-body{padding:1em}.pma-fieldset{border:1px solid #aaa;border-radius:4px;padding:1.5em;margin-top:1em;text-align:left;background:#eee}.pma-fieldset legend{font-weight:700;color:#444}.item{margin:.5em 0}.item label{display:inline-block;width:8em}.textfield{padding:.3em}.tblFooters{text-align:right;background:#d3dce3}.btn-primary{padding:.3em .8em}.alert-danger{background:#fce4e4;border:1px solid #c00;color:#c00;padding:.6em;margin:1em 0;text-align:left;border-radius:4px}.hide{display:none}.logo img{display:none}',
  wp: 'body{font-family:system-ui,sans-serif;max-width:720px;margin:0 auto;padding:2rem;color:#111;background:#f9f9f9;line-height:1.6}.site-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:3rem}.wp-block-site-title a{font-weight:600;color:#111;text-decoration:none}nav a{color:#111}.wp-block-post-title a{color:#111;text-decoration:none;font-size:1.8rem}.wp-block-post-date{color:#666;font-size:.9rem}footer{margin-top:4rem;font-size:.85rem;color:#666}footer a{color:#666}',
};

// ── The router ───────────────────────────────────────────────────────────────

/**
 * What the persona answers. `ctx`: { method, url, host, form, rawBody, creds(), envText(c), site, fallbackHost }.
 * Returns { status, headers, body, kind, logins?, handsOut? }.
 *   kind: 'page' | 'login' | 'bait' | 'probe'   (honeypot.mjs records accordingly)
 */
export function respond(ctx) {
  const host = safeHost(ctx.host, ctx.fallbackHost);
  const base = `http://${host}`;
  const site = ctx.site;
  const [rawPath, query = ''] = String(ctx.url || '/').split('?');
  let path = rawPath || '/';
  try { path = decodeURIComponent(path); } catch { /* keep raw */ }
  const p = path.toLowerCase();
  const q = new URLSearchParams(query);
  const method = ctx.method;

  const html = 'text/html; charset=UTF-8';
  const wpHeaders = { 'Content-Type': html, Link: `<${base}/wp-json/>; rel="https://api.w.org/"` };
  const apache = (status, title, message) => ({ status, headers: { 'Content-Type': 'text/html; charset=iso-8859-1' }, body: apacheError(status, title, message, host), kind: 'probe' });
  const notFound = () => ({ status: 404, headers: { ...wpHeaders, Expires: 'Wed, 11 Jan 1984 05:00:00 GMT', 'Cache-Control': 'no-cache, must-revalidate, max-age=0' }, body: wpPage(base, site, `Page not found &#8211; ${esc(site)}`, '	<h1 class="wp-block-heading">Page not found</h1>\n	<p>The page you are looking for does not exist, or it has been moved. Please try searching using the form below.</p>'), kind: 'probe' });
  const text = (body, status = 200, type = 'text/plain; charset=UTF-8') => ({ status, headers: { 'Content-Type': type }, body, kind: 'bait', handsOut: true });

  if (method === 'OPTIONS') return { status: 200, headers: { Allow: 'GET,POST,OPTIONS,HEAD', 'Content-Type': 'text/html' }, body: '', kind: 'probe' };

  // Apache itself answers these before WordPress sees them.
  if (/^\/\.ht/.test(p)) return apache(403, 'Forbidden', "You don't have permission to access this resource.");
  if (/^\/server-(status|info)/.test(p)) return apache(403, 'Forbidden', "You don't have permission to access this resource.");

  // Leaked files — the bait. Their credentials are GoalStream tripwires.
  if (/^\/(\.env(\.(local|production|prod|bak|backup|old|save|example))?|wp-content\/\.env|\.env~)$/.test(p)) return text(ctx.envText(ctx.creds()));
  if (p === '/.git/config') return text(`[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tbare = false\n\tlogallrefupdates = true\n[remote "origin"]\n\turl = https://deploy:${ctx.creds().apiKey}@api.goalstream.pro/git/goalstream-api.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n[branch "main"]\n\tremote = origin\n\tmerge = refs/heads/main\n`);
  if (p === '/.git/head') return { ...text('ref: refs/heads/main\n'), handsOut: false };
  if (/^\/(backup|db|database|dump|wordpress|wp|site)[\w.-]*\.sql$/.test(p) || /^\/wp-content\/(backup|uploads\/backup)[\w./-]*\.sql$/.test(p)) {
    const c = ctx.creds();
    return text(`-- MySQL dump 10.13  Distrib 8.0.36, for Linux (x86_64)\n--\n-- Host: localhost    Database: wordpress\n-- ------------------------------------------------------\n-- Server version\t8.0.36-0ubuntu0.22.04.1\n\nDROP TABLE IF EXISTS \`wp_users\`;\nCREATE TABLE \`wp_users\` (\n  \`ID\` bigint unsigned NOT NULL AUTO_INCREMENT,\n  \`user_login\` varchar(60) NOT NULL DEFAULT '',\n  \`user_pass\` varchar(255) NOT NULL DEFAULT '',\n  \`user_email\` varchar(100) NOT NULL DEFAULT '',\n  PRIMARY KEY (\`ID\`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;\n\nINSERT INTO \`wp_users\` VALUES (1,'admin','$P$B${rid(15)}','admin@${esc(host.split(':')[0])}');\n\n-- GoalStream API service account (deploy hooks)\n-- ${c.email} / ${c.password}\n-- key: ${c.apiKey}\n-- Dump completed on 2026-12-02 03:15:07\n`, 200, 'application/sql');
  }

  // phpMyAdmin (Apache alias — outside WordPress).
  if (p === '/phpmyadmin') return { status: 301, headers: { Location: `${base}/phpmyadmin/`, 'Content-Type': 'text/html; charset=iso-8859-1' }, body: '', kind: 'page' };
  if (p.startsWith('/phpmyadmin/')) {
    const cookies = [`phpMyAdmin=${rid(13)}; path=/phpmyadmin/; HttpOnly; SameSite=Strict`, 'pma_lang=en; expires=Fri, 15-Jan-2027 10:00:00 GMT; Max-Age=2592000; path=/phpmyadmin/; HttpOnly; SameSite=Strict'];
    const pmaHeaders = { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': cookies, 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store, no-cache, must-revalidate,  pre-check=0, post-check=0, max-age=0', Expires: 'Thu, 19 Nov 1981 08:52:00 GMT' };
    if (/\.css$/.test(p)) return { status: 200, headers: { 'Content-Type': 'text/css' }, body: CSS.pma, kind: 'page' };
    if (/\.(js|png|gif|ico)$/.test(p) || p.startsWith('/phpmyadmin/js/')) return { status: 200, headers: { 'Content-Type': p.endsWith('.js') || p.endsWith('.php') ? 'application/javascript' : 'image/png' }, body: '', kind: 'page' };
    if (p === '/phpmyadmin/' || p === '/phpmyadmin/index.php') {
      if (method === 'POST') {
        const user = ctx.form.get('pma_username') ?? '';
        const pass = ctx.form.get('pma_password') ?? '';
        return { status: 200, headers: pmaHeaders, body: pmaLogin(base, pmaLoginError(user)), kind: 'login', logins: [{ user, pass }] };
      }
      return { status: 200, headers: pmaHeaders, body: pmaLogin(base), kind: 'page' };
    }
    return apache(404, 'Not Found', 'The requested URL was not found on this server.');
  }

  // WordPress.
  if (p === '/wp-login.php') {
    const loginHeaders = {
      'Content-Type': html, Expires: 'Wed, 11 Jan 1984 05:00:00 GMT', 'Cache-Control': 'no-cache, must-revalidate, max-age=0, no-store, private',
      'Set-Cookie': 'wordpress_test_cookie=WP%20Cookie%20check; path=/; HttpOnly', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    };
    if (method === 'POST' && (q.get('action') ?? 'login') === 'login') {
      const user = ctx.form.get('log') ?? '';
      const pass = ctx.form.get('pwd') ?? '';
      return { status: 200, headers: loginHeaders, body: wpLogin(base, site, wpLoginError(base, user, pass)), kind: 'login', logins: [{ user, pass }] };
    }
    return { status: 200, headers: loginHeaders, body: wpLogin(base, site), kind: 'page' };
  }
  if (p === '/xmlrpc.php') {
    if (q.has('rsd')) return { status: 200, headers: { 'Content-Type': 'text/xml; charset=UTF-8' }, body: `<?xml version="1.0" encoding="UTF-8"?><rsd version="1.0" xmlns="http://archipelago.phrasewise.com/rsd"><service><engineName>WordPress</engineName><engineLink>https://wordpress.org/</engineLink><homePageLink>${base}</homePageLink><apis><api name="WordPress" blogID="1" preferred="true" apiLink="${base}/xmlrpc.php" /></apis></service></rsd>`, kind: 'page' };
    if (method !== 'POST') return { status: 405, headers: { 'Content-Type': 'text/plain;charset=UTF-8', Allow: 'POST' }, body: 'XML-RPC server accepts POST requests only.', kind: 'probe' };
    return xmlrpc(String(ctx.rawBody ?? ''));
  }
  if (p === '/wp-cron.php') return { status: 200, headers: { 'Content-Type': html }, body: '', kind: 'probe' };
  if (p === '/wp-admin/admin-ajax.php') return { status: 400, headers: { 'Content-Type': html }, body: '0', kind: 'probe' };
  if (p === '/wp-admin' || p.startsWith('/wp-admin/')) {
    if (/\.css$/.test(p)) return { status: 200, headers: { 'Content-Type': 'text/css' }, body: p.endsWith('login.min.css') ? CSS.login : '', kind: 'page' };
    if (/\.(js|png|svg|gif)$/.test(p)) return { status: 200, headers: { 'Content-Type': p.endsWith('.js') ? 'application/javascript' : 'image/png' }, body: '', kind: 'page' };
    return { status: 302, headers: { Location: `${base}/wp-login.php?redirect_to=${encodeURIComponent(`${base}/wp-admin/`)}&reauth=1`, 'Content-Type': html, Expires: 'Wed, 11 Jan 1984 05:00:00 GMT', 'Cache-Control': 'no-cache, must-revalidate, max-age=0' }, body: '', kind: 'probe' };
  }
  if (p.startsWith('/wp-includes/') || p.startsWith('/wp-content/')) {
    if (p.endsWith('/')) return { status: 200, headers: { 'Content-Type': html }, body: '', kind: 'probe' };   // index.php: "Silence is golden"
    if (/\.css$/.test(p)) return { status: 200, headers: { 'Content-Type': 'text/css' }, body: p.includes('twentytwentyfour') ? CSS.wp : '', kind: 'page' };
    if (/\.js$/.test(p)) return { status: 200, headers: { 'Content-Type': 'application/javascript' }, body: '', kind: 'page' };
    if (/\.php$/.test(p)) return { status: 500, headers: { 'Content-Type': html }, body: '', kind: 'probe' };   // direct hits on plugin files
    return notFound();
  }
  if (p === '/wp-json' || p === '/wp-json/' || q.get('rest_route') === '/') {
    return { status: 200, headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Robots-Tag': 'noindex', 'Access-Control-Expose-Headers': 'X-WP-Total, X-WP-TotalPages, Link', Allow: 'GET' }, body: JSON.stringify({ name: site, description: '', url: base, home: base, gmt_offset: '0', timezone_string: '', namespaces: ['oembed/1.0', 'wp/v2', 'wp-site-health/v1', 'wp-block-editor/v1'], authentication: [], routes: {} }), kind: 'probe' };
  }
  if (/^\/wp-json\/wp\/v2\/users\/?$/.test(p) || q.get('rest_route') === '/wp/v2/users') {
    return { status: 200, headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-WP-Total': '1', 'X-WP-TotalPages': '1' }, body: JSON.stringify([{ id: 1, name: 'admin', url: '', description: '', link: `${base}/author/admin/`, slug: 'admin', avatar_urls: { 24: 'https://secure.gravatar.com/avatar/?s=24&d=mm&r=g' }, meta: [] }]), kind: 'probe' };
  }
  if (p.startsWith('/wp-json/')) return { status: 404, headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify({ code: 'rest_no_route', message: 'No route was found matching the URL and request method.', data: { status: 404 } }), kind: 'probe' };
  if (p === '/robots.txt') return { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: `User-agent: *\nDisallow: /wp-admin/\nAllow: /wp-admin/admin-ajax.php\n\nSitemap: ${base}/wp-sitemap.xml\n`, kind: 'page' };
  if (p === '/wp-sitemap.xml') return { status: 200, headers: { 'Content-Type': 'application/xml; charset=UTF-8' }, body: `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${base}/wp-sitemap-posts-post-1.xml</loc></sitemap><sitemap><loc>${base}/wp-sitemap-users-1.xml</loc></sitemap></sitemapindex>\n`, kind: 'page' };
  if (p === '/feed' || p === '/feed/') return { status: 200, headers: { 'Content-Type': 'application/rss+xml; charset=UTF-8' }, body: `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${esc(site)}</title><link>${base}</link><generator>https://wordpress.org/?v=${STACK.wp}</generator><item><title>Hello world!</title><link>${base}/2023/03/14/hello-world/</link></item></channel></rss>`, kind: 'page' };
  if (p === '/' || p === '/index.php') {
    if (/^\d+$/.test(q.get('author') ?? '')) {
      return q.get('author') === '1'
        ? { status: 301, headers: { Location: `${base}/author/admin/`, 'Content-Type': html }, body: '', kind: 'probe' }
        : notFound();
    }
    return { status: 200, headers: wpHeaders, body: wpPage(base, site, `${esc(site)}`, helloWorld(base)), kind: 'page' };
  }
  if (p === '/author/admin/' || p === '/2023/03/14/hello-world/') return { status: 200, headers: wpHeaders, body: wpPage(base, site, `${p.startsWith('/author') ? 'admin' : 'Hello world!'} &#8211; ${esc(site)}`, helloWorld(base)), kind: 'page' };
  if (p === '/sample-page/') return { status: 200, headers: wpHeaders, body: wpPage(base, site, `Sample Page &#8211; ${esc(site)}`, '	<h1 class="wp-block-heading">Sample Page</h1>\n	<p>This is an example page. It&#8217;s different from a blog post because it will stay in one place and will show up in your site navigation.</p>'), kind: 'page' };
  if (p === '/readme.html' || p === '/license.txt') return { status: 200, headers: { 'Content-Type': p.endsWith('.txt') ? 'text/plain' : html }, body: p.endsWith('.txt') ? 'WordPress - Web publishing software\n\nCopyright 2011-2023 by the contributors\n' : `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8" /><title>WordPress &#8250; ReadMe</title></head><body><h1 id="logo">WordPress</h1><p style="text-align: center">Semantic Personal Publishing Platform</p></body></html>`, kind: 'probe' };

  return notFound();
}

/** xmlrpc.php: records every username/password in wp.getUsersBlogs and system.multicall brute force. */
export function xmlrpc(body) {
  const method = /<methodName>\s*([\w.]+)\s*<\/methodName>/.exec(body)?.[1] ?? '';
  const strings = [...body.matchAll(/<(?:string)>([^<]{0,200})<\/string>|<value>(?!\s*<)([^<]{1,200})<\/value>/g)].map((m) => (m[1] ?? m[2] ?? '').trim());
  const xml = (inner) => `<?xml version="1.0" encoding="UTF-8"?>\n<methodResponse>\n${inner}\n</methodResponse>\n`;
  const fault = (code, msg) => `  <fault>\n    <value>\n      <struct>\n        <member>\n          <name>faultCode</name>\n          <value><int>${code}</int></value>\n        </member>\n        <member>\n          <name>faultString</name>\n          <value><string>${msg}</string></value>\n        </member>\n      </struct>\n    </value>\n  </fault>`;
  const headers = { 'Content-Type': 'text/xml; charset=UTF-8', Connection: 'close' };
  const logins = [];
  if (method === 'system.listMethods') {
    const list = ['system.multicall', 'system.listMethods', 'system.getCapabilities', 'wp.getUsersBlogs', 'wp.getPosts', 'wp.newPost', 'wp.uploadFile', 'pingback.ping', 'pingback.extensions.getPingbacks'];
    return { status: 200, headers, body: xml(`  <params>\n    <param>\n      <value>\n      <array><data>\n${list.map((m) => `  <value><string>${m}</string></value>`).join('\n')}\n</data></array>\n      </value>\n    </param>\n  </params>`), kind: 'probe' };
  }
  if (method === 'wp.getUsersBlogs' || /^(wp|metaWeblog|blogger)\./.test(method)) {
    const [user, pass] = method === 'wp.getUsersBlogs' ? strings : strings.slice(1);
    logins.push({ user: user ?? '', pass: pass ?? '' });
    return { status: 200, headers, body: xml(fault(403, 'Incorrect username or password.')), kind: 'login', logins };
  }
  if (method === 'system.multicall') {
    // Each inner call is methodName wp.getUsersBlogs + username + password.
    for (let i = 0; i < strings.length && logins.length < 200; i++) {
      if (strings[i] === 'wp.getUsersBlogs') { logins.push({ user: strings[i + 1] ?? '', pass: strings[i + 2] ?? '' }); i += 2; }
    }
    const one = `<value><struct>\n  <member><name>faultCode</name><value><int>403</int></value></member>\n  <member><name>faultString</name><value><string>Incorrect username or password.</string></value></member>\n</struct></value>`;
    return { status: 200, headers, body: xml(`  <params>\n    <param>\n      <value>\n      <array><data>\n${Array.from({ length: Math.max(1, logins.length) }, () => one).join('\n')}\n</data></array>\n      </value>\n    </param>\n  </params>`), kind: 'login', logins };
  }
  if (method === 'pingback.ping') return { status: 200, headers, body: xml(fault(0, '')), kind: 'probe' };
  return { status: 200, headers, body: xml(fault(-32601, 'server error. requested method ' + (method.replace(/[^\w.]/g, '') || 'unknown') + ' does not exist.')), kind: 'probe' };
}
