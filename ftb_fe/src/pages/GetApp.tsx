import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Info, RefreshCw, ShieldCheck, Smartphone, SquarePlus } from 'lucide-react';
import { apiUrl } from '../lib/config.js';
import { androidLabel, formatDate, formatSize, type PublicApp } from '../lib/apps.js';
import { Skeleton } from '../components/Skeleton.js';
import IosInstallGuide from '../components/IosInstallGuide.js';
import { detectIosBrowser, detectPlatform, isStandalone, type IosBrowser } from '../lib/platform.js';
import { usePageSeo } from '../lib/seo.js';
import { PLAY_STORE_URL } from '../lib/stores.js';

/**
 * /app — download the Android app. Serves whichever build is live in the
 * admin console (Admin → App); the download link always points at the live
 * build, so nothing here changes when a new version is published.
 *
 * iPhone and iPad get a Home Screen icon instead (there is no iOS build):
 * in Safari one tap downloads a Web Clip profile (see IosInstall below);
 * elsewhere a guide to the share menu's steps, see IosInstallGuide.
 * Computers see the Android download plus a link to the iPhone steps.
 */
export default function GetApp() {
  usePageSeo('/app');
  const [apps, setApps] = useState<PublicApp[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [platform] = useState(detectPlatform);
  const [guide, setGuide] = useState<IosBrowser | null | false>(false);   // false = closed; null = the computer variant

  useEffect(() => {
    fetch(apiUrl('/api/apps'))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setApps)
      .catch(() => setFailed(true));
  }, []);

  const app = apps?.find((a) => a.available) ?? apps?.[0] ?? null;
  const v = app?.latest ?? null;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <div className="card hover:border-white/5 relative overflow-hidden p-6 sm:p-10">
        <div className="pointer-events-none absolute -top-32 -right-32 h-80 w-80 rounded-full bg-brand-400/12 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -left-24 h-72 w-72 rounded-full bg-goal-green/10 blur-3xl" />

        <div className="relative grid md:grid-cols-[1fr_auto] gap-8 items-center">
          <div className="min-w-0">
            <span className="pill bg-brand-400/15 text-brand-300 ring-brand-400/30 mb-4"><Smartphone size={13} /> {platform === 'ios' ? 'iPhone & iPad' : 'Android app'}</span>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight">
              <span className="text-white">Goal</span><span className="wordmark-accent">Stream</span> <span className="text-white">on your phone</span>
            </h1>
            <p className="text-white/55 mt-3 max-w-xl">
              {app?.description ?? 'Live scores, fixtures for every league and live match streams — on your phone.'}
            </p>

            {platform === 'ios' ? (
              <IosInstall onOpenGuide={() => setGuide(detectIosBrowser())} />
            ) : PLAY_STORE_URL ? (
              <>
                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <a href={PLAY_STORE_URL} target="_blank" rel="noopener" className="btn-primary text-base px-6 py-3 inline-flex items-center gap-2">
                    <Download size={19} /> Get it on Google Play
                  </a>
                  {v && app && (
                    <a href={apiUrl(app.download_path)} className="text-sm font-semibold text-brand-300 hover:underline underline-offset-2" download>
                      or download the APK (version {v.version_name})
                    </a>
                  )}
                </div>
                <p className="text-xs text-white/55 mt-3">Free. Updates arrive through Google Play.</p>
              </>
            ) : failed ? (
              <p className="mt-6 text-sm text-amber-200/90">The download is unavailable right now. Please try again in a moment.</p>
            ) : !apps ? (
              <div className="mt-7 flex gap-3"><Skeleton className="h-12 w-56 rounded-lg" /><Skeleton className="h-12 w-32 rounded-lg" /></div>
            ) : v && app ? (
              <>
                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <a href={apiUrl(app.download_path)} className="btn-primary text-base px-6 py-3 inline-flex items-center gap-2" download>
                    <Download size={19} /> Download for Android
                  </a>
                  <div className="text-sm text-white/50 leading-tight">
                    <p className="font-semibold text-white/80">Version {v.version_name}</p>
                    <p>{formatSize(v.file_size)}{androidLabel(v.min_sdk) ? ` · ${androidLabel(v.min_sdk)}` : ''}</p>
                  </div>
                </div>
                <p className="text-xs text-white/55 mt-3">Updated {formatDate(v.published_at)}. The app updates itself from now on.</p>
              </>
            ) : (
              <p className="mt-6 text-sm text-white/55">The Android app is coming soon. Check back shortly.</p>
            )}

            {platform === 'other' && (
              <p className="mt-4 text-sm text-white/60">
                On an iPhone or iPad?{' '}
                <button type="button" onClick={() => setGuide(null)} className="font-semibold text-brand-300 hover:text-brand-200 underline-offset-2 hover:underline">
                  Add GoalStream to your Home Screen
                </button>
              </p>
            )}
          </div>

          <div className="hidden md:flex h-40 w-40 rounded-[2.2rem] bg-brand-trail items-center justify-center shadow-brand-lg">
            <Smartphone size={64} className="text-ink-950" />
          </div>
        </div>
      </div>

      {v && platform !== 'ios' && (
        <div className="grid md:grid-cols-2 gap-5 mt-5">
          <div className="card hover:border-white/5 p-6">
            <h2 className="font-bold mb-4">Install in three steps</h2>
            <ol className="space-y-4 text-sm text-white/60">
              {[
                ['Download', 'Tap “Download for Android” on your phone. The file is about ' + formatSize(v.file_size) + '.'],
                ['Allow the install', 'Open the downloaded file. If Android asks, allow installs from your browser — only this once.'],
                ['Open GoalStream', 'Install and open the app. New versions are offered inside the app automatically.'],
              ].map(([title, text], i) => (
                <li key={title} className="flex gap-3">
                  <span className="h-7 w-7 shrink-0 rounded-full bg-brand-400/15 ring-1 ring-brand-400/30 text-brand-300 text-sm font-bold flex items-center justify-center">{i + 1}</span>
                  <span><b className="text-white/85 block">{title}</b>{text}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="card hover:border-white/5 p-6">
            <h2 className="font-bold mb-4">What's new in {v.version_name}</h2>
            {v.release_notes.length ? (
              <ul className="space-y-2">
                {v.release_notes.map((line, i) => (
                  <li key={i} className="flex gap-2.5 text-sm text-white/70">
                    <CheckCircle2 size={16} className="text-green-400 shrink-0 mt-0.5" /> {line}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-white/60">Improvements and fixes.</p>
            )}
            <div className="mt-5 pt-4 border-t border-white/5 space-y-2 text-xs text-white/60">
              <p className="flex gap-2"><ShieldCheck size={15} className="shrink-0 text-brand-300" /> Every download is checked against its SHA-256 fingerprint before it is installed.</p>
              <p className="flex gap-2"><RefreshCw size={15} className="shrink-0 text-brand-300" /> Already installed? Open the app — it offers the update itself.</p>
            </div>
          </div>
        </div>
      )}

      {guide !== false && <IosInstallGuide browser={guide} onClose={() => setGuide(false)} />}
    </div>
  );
}

/** Built by scripts/web-clip.mjs, served with the profile content type by deploy/site.caddy. */
const WEB_CLIP_PROFILE = '/goalstream.mobileconfig';

/**
 * The iPhone / iPad action. Running from the Home Screen already → says so.
 *
 * In Safari it is one tap: the button downloads a Web Clip profile, the only
 * way a web page can start a Home Screen install on iOS. iOS then needs the
 * visitor to confirm in Settings (Apple allows no way around that), so the
 * last taps are shown once the download starts. Other browsers and in-app
 * browsers can't install profiles, so they get the share-menu guide.
 *
 * From a browser tab iOS can't tell us whether an icon already exists, so the
 * page never claims one was added.
 */
function IosInstall({ onOpenGuide }: { onOpenGuide: () => void }) {
  const [installed, setInstalled] = useState(false);
  const [opened, setOpened] = useState(false);
  const [browser] = useState(detectIosBrowser);
  const oneTap = browser === 'safari';

  const add = (e: React.MouseEvent) => {
    if (isStandalone()) { e.preventDefault(); setInstalled(true); return; }
    setOpened(true);
    if (!oneTap) { e.preventDefault(); onOpenGuide(); }
    // Safari: the link itself downloads the profile — nothing else to do here.
  };

  return (
    <>
      <div className="mt-7 flex flex-wrap items-center gap-3">
        <a href={WEB_CLIP_PROFILE} onClick={add} className="btn-primary text-base px-6 py-3 inline-flex items-center gap-2">
          <SquarePlus size={19} /> {oneTap ? 'Install GoalStream' : 'Add to Home Screen'}
        </a>
        {opened && !installed && !oneTap && (
          <button type="button" onClick={onOpenGuide} className="text-sm font-semibold text-brand-300 hover:text-brand-200 hover:underline underline-offset-2">
            Show the steps again
          </button>
        )}
      </div>
      <div aria-live="polite">
        {installed ? (
          <p className="mt-3 text-sm text-green-400 flex gap-2"><CheckCircle2 size={16} className="shrink-0 mt-0.5" /> GoalStream is already installed — you’re using it from your Home Screen.</p>
        ) : opened && oneTap ? (
          <div className="mt-4 rounded-xl bg-white/5 ring-1 ring-white/10 p-4 max-w-md">
            <p className="text-sm font-semibold text-white/85">Almost done — finish in Settings:</p>
            <ol className="mt-2 space-y-1.5 text-sm text-white/60 list-decimal list-inside">
              <li>Tap <b className="text-white/80">Allow</b>, then <b className="text-white/80">Close</b>.</li>
              <li>Open <b className="text-white/80">Settings</b> and tap <b className="text-white/80">Profile Downloaded</b> at the top.</li>
              <li>Tap <b className="text-white/80">Install</b> and confirm. GoalStream appears on your Home Screen.</li>
            </ol>
            <p className="mt-3 text-xs text-white/50">
              It only adds the icon — nothing else on your iPhone changes, and you can remove it like any app.{' '}
              <button type="button" onClick={onOpenGuide} className="font-semibold text-brand-300 hover:text-brand-200 hover:underline underline-offset-2">
                Prefer to add it by hand?
              </button>
            </p>
          </div>
        ) : (
          <p className="mt-3 text-xs text-white/60 flex gap-2"><Info size={14} className="shrink-0 mt-px" /> Free, no App Store needed. Already added it? Open GoalStream from your Home Screen.</p>
        )}
      </div>
    </>
  );
}
