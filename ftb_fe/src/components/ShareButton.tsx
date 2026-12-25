import React, { useEffect, useRef, useState } from 'react';
import { Share2, Check, Link as LinkIcon } from 'lucide-react';
import { Match } from '../types.js';

/** The absolute, shareable URL of a match page. */
export function matchUrl(match: Pick<Match, 'id'>): string {
  return `${window.location.origin}/match/${encodeURIComponent(match.id)}`;
}

/** One line that reads well in a chat: "Rostov 1-0 Dynamo Moscow — LIVE · Russian Premier League". */
export function matchShareText(match: Match): string {
  // Only a confirmed score is shared; otherwise "A vs B".
  const teams = match.status === 'UPCOMING' || match.homeScore == null || match.awayScore == null
    ? `${match.homeTeam.name} vs ${match.awayTeam.name}`
    : `${match.homeTeam.name} ${match.homeScore}-${match.awayScore} ${match.awayTeam.name}`;
  const state = match.status === 'LIVE' || match.status === 'HT'
    ? 'LIVE now'
    : match.status === 'FINISHED'
      ? 'Full time'
      : `Kicks off ${new Date(match.startTime).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`;
  return `${teams} — ${state} · ${match.league.name}`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Clipboard API refused (insecure context, permissions); fall through.
  }
  // Older browsers and plain-http origins: a hidden textarea and execCommand.
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

interface ShareButtonProps {
  match: Match;
  size?: number;
  className?: string;
  /** Show "Share" / "Copied" text beside the icon (the match page); icon-only in lists. */
  label?: boolean;
}

/**
 * Shares a match link. On a phone this opens the system share sheet (WhatsApp,
 * Telegram, Messages…); elsewhere it copies the link and confirms for a moment.
 * Safe inside a card that is itself a link: the click never bubbles.
 */
export function ShareButton({ match, size = 15, className = '', label = false }: ShareButtonProps) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const flash = (next: 'copied' | 'failed') => {
    setState(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 2000);
  };

  const share = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const url = matchUrl(match);
    const text = matchShareText(match);
    // Only a touch-first browser offers a useful share sheet; on desktop
    // Chrome/Edge navigator.share exists but opens a clumsy OS dialog, so the
    // link is copied there instead.
    const canShare = typeof navigator.share === 'function' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (canShare) {
      try {
        await navigator.share({ title: text, text, url });
        return;
      } catch (err) {
        // The viewer closed the sheet: nothing to report. Anything else falls back to copying.
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    flash((await copyText(url)) ? 'copied' : 'failed');
  };

  const title = state === 'copied' ? 'Link copied' : state === 'failed' ? 'Could not copy — long-press the address bar' : 'Share match link';
  const Icon = state === 'copied' ? Check : state === 'failed' ? LinkIcon : Share2;

  return (
    <button
      type="button"
      onClick={share}
      title={title}
      aria-label={title}
      aria-live="polite"
      className={`p-1 min-w-6 min-h-6 justify-center rounded-md transition-colors inline-flex items-center gap-1.5 ${
        state === 'copied' ? 'text-green-400' : 'text-white/55 hover:text-brand-300'
      } ${className}`}
    >
      <Icon size={size} />
      {label && (
        <span className="text-sm font-semibold">
          {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Share'}
        </span>
      )}
    </button>
  );
}
