/**
 * Casual-copy protection for the public site, production builds only.
 *
 * Blocks the right-click menu, the DevTools / view-source / save-page
 * shortcuts, text selection and image/video dragging, and detaches the React
 * DevTools extension. This stops casual visitors, not a determined one — the
 * real protection is on the server (neutral payloads, rate limits, the daily
 * watch limit). Imported first in main.tsx so it runs before React loads.
 *
 * Form fields stay fully usable (right-click paste, selecting what you typed),
 * and the admin console (/admin) is left alone.
 */

const isAdmin = () => window.location.pathname.startsWith('/admin');

function isEditable(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : null;
  return !!el?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
}

/** DevTools, view source and save page — on Windows/Linux and on macOS. */
function isBlockedShortcut(e: KeyboardEvent): boolean {
  const key = e.key.toLowerCase();
  if (e.key === 'F12') return true;
  const mod = e.ctrlKey || e.metaKey;
  if (!mod) return false;
  // Ctrl+Shift+I/J/C/K (Chrome, Edge, Firefox), Cmd+Option+I/J/C/U (macOS).
  if ((e.shiftKey || e.altKey) && ['i', 'j', 'c', 'k', 'u'].includes(key)) return true;
  // Ctrl+U view source, Ctrl+S save page.
  return !e.shiftKey && !e.altKey && (key === 'u' || key === 's');
}

function detachReactDevTools() {
  const hook = (window as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: Record<string, unknown> }).__REACT_DEVTOOLS_GLOBAL_HOOK__;
  if (!hook || typeof hook !== 'object') return;
  for (const k of Object.keys(hook)) {
    try { hook[k] = typeof hook[k] === 'function' ? () => {} : null; } catch { /* read-only: skip */ }
  }
}

function install() {
  detachReactDevTools();

  document.addEventListener('contextmenu', (e) => {
    if (isAdmin() || isEditable(e.target)) return;
    e.preventDefault();
  }, { capture: true });

  document.addEventListener('keydown', (e) => {
    if (isAdmin() || !isBlockedShortcut(e)) return;
    e.preventDefault();
    e.stopPropagation();
  }, { capture: true });

  document.addEventListener('selectstart', (e) => {
    if (isAdmin() || isEditable(e.target)) return;
    e.preventDefault();
  }, { capture: true });

  document.addEventListener('dragstart', (e) => {
    const el = e.target instanceof Element ? e.target : null;
    if (el?.closest('img, video, a')) e.preventDefault();
  }, { capture: true });

  // For anyone who opens the console anyway (menus still reach DevTools).
  // Called through a local so the production build's console stripping keeps it.
  const out = globalThis.console;
  out.log('%cStop!', 'color:#ef4444;font-size:40px;font-weight:800');
  out.log('%cThis is a browser feature for developers. If someone told you to paste something here, it is a scam and could give them access to your GoalStream account.', 'font-size:14px');
}

if (import.meta.env.PROD && typeof window !== 'undefined') install();

export {};
