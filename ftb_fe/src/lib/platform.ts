/**
 * Which device and browser the page is open in — enough for /app to offer
 * the right install path: the APK on Android, Add to Home Screen on iPhone
 * and iPad. Read once per call; nothing here changes during a visit.
 */

export type Platform = 'ios' | 'android' | 'other';

/** How an iPhone / iPad visitor can add the site: Safari, another browser's share menu, or not at all from here. */
export type IosBrowser = 'safari' | 'other-browser' | 'in-app';

const ua = () => (typeof navigator === 'undefined' ? '' : navigator.userAgent);

export function detectPlatform(): Platform {
  const agent = ua();
  if (/Android/i.test(agent)) return 'android';
  if (/iPhone|iPad|iPod/i.test(agent)) return 'ios';
  // iPadOS asks for desktop sites by default and reports itself as a Mac;
  // only the touch screen gives it away.
  if (/Macintosh/i.test(agent) && navigator.maxTouchPoints > 1) return 'ios';
  return 'other';
}

export function detectIosBrowser(): IosBrowser {
  const agent = ua();
  // Apps that open links in their own web view (no Add to Home Screen there).
  if (/FBAN|FBAV|FB_IAB|Instagram|Line\/|Twitter|MicroMessenger|TikTok|musical_ly|Snapchat|LinkedInApp|Pinterest|GSA\/|Telegram|Messenger/i.test(agent)) {
    return 'in-app';
  }
  // Chrome, Firefox, Edge, Opera… — since iOS 16.4 their share menus can add to the Home Screen too.
  if (/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|Brave|DuckDuckGo|YaBrowser/i.test(agent)) return 'other-browser';
  // Safari says "Safari"; a web view embedded by some other app does not.
  return /Safari\//i.test(agent) ? 'safari' : 'in-app';
}

/**
 * True when the site is running from a Home Screen icon. `navigator.standalone`
 * is iOS Safari's own flag; the display-mode query covers everything else.
 * From an ordinary browser tab there is no way to tell whether an icon
 * exists, so false means "not running as the app", not "not installed".
 */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  try {
    return ['standalone', 'fullscreen', 'minimal-ui'].some((m) => window.matchMedia(`(display-mode: ${m})`).matches);
  } catch {
    return false;
  }
}
