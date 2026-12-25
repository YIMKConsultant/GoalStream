import { apiUrl } from './config.js';

/**
 * Production-only browser plumbing, started from main.tsx:
 *
 *   registerServiceWorker()  public/sw.js (offline page, fast repeat visits).
 *     A new deploy installs a new worker that waits; a small bar offers
 *     "Refresh" and the page reloads only when the visitor clicks it (PWA-08).
 *   reportCrashes()          uncaught errors → POST /api/crash (Admin →
 *     Activity → Crashes). At most 5 per page view; the server scrubs emails,
 *     tokens and query strings as well.
 */

const VERSION = String(import.meta.env.VITE_APP_VERSION || '1.0.0');

function showUpdateBar(worker: ServiceWorker) {
  if (document.getElementById('gs-update')) return;
  const bar = document.createElement('div');
  bar.id = 'gs-update';
  bar.setAttribute('role', 'status');
  bar.style.cssText = 'position:fixed;left:50%;bottom:max(16px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:100;'
    + 'display:flex;gap:12px;align-items:center;max-width:calc(100vw - 32px);padding:10px 12px 10px 16px;border-radius:14px;'
    + 'background:#0D1A2B;border:1px solid #1C2C42;color:#E8EEF6;font:600 14px/1.4 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.4)';
  bar.innerHTML = '<span>A new version of GoalStream is ready.</span>';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'Refresh';
  btn.style.cssText = 'font:inherit;font-weight:800;color:#04121C;background:#22C8E8;border:0;border-radius:10px;padding:8px 14px;cursor:pointer;min-height:40px';
  btn.onclick = () => worker.postMessage('SKIP_WAITING');
  bar.appendChild(btn);
  document.body.appendChild(bar);
}

export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      const offer = (w: ServiceWorker | null) => { if (w && navigator.serviceWorker.controller) showUpdateBar(w); };
      offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); });
      });
      // Check for a new deploy when the tab comes back, and hourly while open.
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void reg.update(); });
      setInterval(() => void reg.update(), 3600_000);
    }).catch(() => { /* unsupported or blocked: the site works the same */ });
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading || !document.getElementById('gs-update')) return;
      reloading = true;
      window.location.reload();
    });
  });
}

export function reportCrashes() {
  if (!import.meta.env.PROD) return;
  let sent = 0;
  const send = (message: string, stack: string | undefined, fatal: boolean) => {
    if (sent >= 5 || !message) return;
    sent += 1;
    const body = JSON.stringify({ platform: 'web', message: message.slice(0, 500), stack: stack?.slice(0, 8000), app_version: VERSION, os_version: navigator.userAgent.slice(0, 64), fatal });
    try {
      fetch(apiUrl('/api/crash'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-GoalStream-Client': 'web' }, body, keepalive: true }).catch(() => {});
    } catch { /* never let reporting break the page */ }
  };
  window.addEventListener('error', (e) => {
    // Failed images/scripts from other sites are not our crashes.
    if (!e.error && !e.message) return;
    send(String(e.message || e.error), e.error?.stack, true);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    // Network blips and aborted requests are expected on a live site.
    if (r?.name === 'AbortError' || r?.name === 'ApiError' || r?.status) return;
    send(String(r?.message ?? r), r?.stack, false);
  });
}
