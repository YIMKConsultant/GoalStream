import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, Lock, Play, RefreshCw, Tv, UserPlus, LogIn, Ban } from 'lucide-react';
import type { Match, StreamLink } from '../types.js';
import { useWatch } from '../context/WatchContext.js';
import { openStreams, pingWatch, quotaText, untilReset, type WatchRefusal } from '../lib/watch.js';
import { isUpcoming, timeUntil } from '../lib/matchStatus.js';
import { PlayerSkeleton } from './Skeleton.js';

/**
 * The player behind the daily watch limit.
 *
 * Nothing is fetched until the viewer presses Watch: that request takes one of
 * today's slots on the server (reopening a match already opened today is
 * free, and a match with no stream yet costs nothing). When the limit is used
 * up the server says so and this shows why and when it resets.
 */

// The player and hls.js are fetched only once a viewer presses Watch.
const StreamPlayer = lazy(() => import('./StreamPlayer.js'));

type State = 'idle' | 'loading' | 'playing' | 'empty' | 'refused' | 'error';
const PING_SECONDS = 60;

function Stage({ children, tone = 'plain' }: { children: React.ReactNode; tone?: 'plain' | 'warn' }) {
  return (
    <div className={`aspect-video rounded-xl flex flex-col items-center justify-center text-center gap-3 p-6 border ${
      tone === 'warn' ? 'bg-pitch-900 border-amber-400/30' : 'bg-pitch-800 border-white/5'}`}>
      {children}
    </div>
  );
}

function LimitPanel({ refusal }: { refusal: WatchRefusal }) {
  const blocked = refusal.code === 'WATCH_BLOCKED';
  const guest = refusal.role === 'guest';
  return (
    <Stage tone="warn">
      {blocked ? <Ban size={36} className="text-amber-300" /> : <Lock size={36} className="text-amber-300" />}
      <p className="text-lg sm:text-xl font-extrabold">{blocked ? (guest ? 'Sign in to watch' : 'Watching not available') : 'Daily limit reached'}</p>
      <p className="text-sm text-white/60 max-w-md">{refusal.message.replace(/^Daily limit reached\s*[—-]\s*/, '').replace(/^./, (c) => c.toUpperCase())}</p>
      {!blocked && refusal.resets_at && (
        <p className="text-xs text-white/60 flex items-center gap-1.5">
          <Clock size={13} /> Resets {untilReset(refusal.resets_at)} ({new Date(refusal.resets_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})
        </p>
      )}
      {guest ? (
        <div className="flex flex-wrap justify-center gap-2 mt-1">
          <Link to="/signup" className="btn-solid text-sm px-4 py-2 flex items-center gap-1.5"><UserPlus size={15} /> Create a free account</Link>
          <Link to="/login" className="btn-ghost text-sm px-4 py-2 flex items-center gap-1.5"><LogIn size={15} /> Sign in</Link>
        </div>
      ) : refusal.role === 'user' && !blocked ? (
        <p className="text-xs text-white/60">Superuser accounts can watch more matches per day.</p>
      ) : null}
    </Stage>
  );
}

export default function WatchGate({ match, title }: { match: Match; title: string }) {
  const { quota, refreshQuota, watchedToday } = useWatch();
  const [state, setState] = useState<State>('idle');
  const [streams, setStreams] = useState<StreamLink[]>([]);
  const [refusal, setRefusal] = useState<WatchRefusal | null>(null);
  const autoTried = useRef(false);
  const live = match.status === 'LIVE' || match.status === 'HT';

  // A different match starts from scratch.
  useEffect(() => {
    setState('idle'); setStreams([]); setRefusal(null); autoTried.current = false;
  }, [match.id]);

  const start = useCallback(async () => {
    setState('loading');
    const r = await openStreams(match.id);
    void refreshQuota();
    if ('streams' in r) {
      setStreams(r.streams);
      setState(r.streams.length ? 'playing' : 'empty');
    } else {
      setRefusal(r);
      setState(r.code === 'ERROR' ? 'error' : 'refused');
    }
  }, [match.id, refreshQuota]);

  // Already opened today → free, so open it straight away.
  useEffect(() => {
    if (autoTried.current || state !== 'idle' || !quota || !watchedToday(match.id) || quota.limit === 0) return;
    autoTried.current = true;
    void start();
  }, [quota, match.id, state, start, watchedToday]);

  // Viewing-time heartbeat while playing and the tab is visible.
  useEffect(() => {
    if (state !== 'playing') return;
    let session: number | undefined;
    const id = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      session = await pingWatch(match.id, PING_SECONDS, session);
    }, PING_SECONDS * 1000);
    return () => clearInterval(id);
  }, [state, match.id]);

  if (isUpcoming(match) && state === 'idle') {
    return (
      <Stage>
        <Clock size={34} className="text-white/50" />
        <p className="font-bold text-white/70">Kicks off {timeUntil(match.startTime) ?? 'later'}</p>
        <p className="text-sm text-white/60">Streams are listed around kickoff — come back then.</p>
      </Stage>
    );
  }

  if (state === 'loading') return <PlayerSkeleton />;
  if (state === 'playing') return <Suspense fallback={<PlayerSkeleton />}><StreamPlayer streams={streams} isLive={live} /></Suspense>;
  if (state === 'refused' && refusal) return <LimitPanel refusal={refusal} />;

  if (state === 'empty' || state === 'error') {
    return (
      <Stage>
        <Tv size={34} className="text-white/50" />
        <p className="font-bold text-white/70">{state === 'empty' ? 'No stream yet' : 'Could not load the stream'}</p>
        <p className="text-sm text-white/60 max-w-md">
          {state === 'empty'
            ? 'No stream link is listed for this match yet. Links appear at kickoff. This did not use one of your daily matches.'
            : refusal?.message}
        </p>
        <button onClick={start} className="btn-ghost text-sm px-4 py-2 flex items-center gap-1.5"><RefreshCw size={14} /> Check again</button>
      </Stage>
    );
  }

  // idle
  const already = watchedToday(match.id);
  return (
    <Stage>
      <button
        onClick={start}
        className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-brand-400 text-pitch-900 flex items-center justify-center shadow-lg shadow-brand-400/20 hover:scale-105 transition-transform"
        aria-label={`Watch ${title}`}
      >
        <Play size={32} className="ml-1 fill-current" />
      </button>
      <p className="font-bold text-white/80">Watch {live ? 'live' : 'now'}</p>
      {quota && (
        <p className="text-xs text-white/60">
          {already ? 'Opened today — watching again is free' : quotaText(quota)}
          {!already && quota.limit > 0 && ' · this match will use 1'}
        </p>
      )}
    </Stage>
  );
}
