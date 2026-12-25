import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { io, Socket } from 'socket.io-client';
import { ApiStatus, FeedPatch, FeedSnapshot, League, Match, Team } from '../types.js';
import { API_URL } from '../lib/config.js';
import { api } from '../lib/client.js';
import { fetchMatchById } from '../lib/api.js';
import { useAuth } from './AuthContext.js';
import { report as reportMaintenance, type MaintenanceView } from '../lib/maintenance.js';

/**
 * App-wide data: every fixture the feed is carrying, the competitions and
 * clubs derived from them, the API status, and the viewer's favourites.
 *
 * The server pushes the whole feed over Socket.IO whenever it changes, so
 * there is no polling here: one socket per tab, one message per change, and
 * the live minute keeps ticking whichever page is open.
 *
 * Favourites live in this browser, and — when signed in — in the account
 * too, so they follow the user between the website and the app.
 */

const FAVORITES_KEY = 'football_stream_favorites';

interface DataContextValue {
  matches: Match[];
  leagues: League[];
  teams: Team[];
  apiStatus: ApiStatus | null;
  loading: boolean;
  refreshing: boolean;
  /** No snapshot has ever arrived and the socket cannot connect. */
  failed: boolean;
  /** The socket is currently connected to the server. */
  connected: boolean;
  refresh: () => Promise<void>;
  favorites: string[];
  isFavorite: (matchId: string) => boolean;
  toggleFavorite: (matchId: string) => void;
  clearFavorites: () => void;
}

const DataContext = createContext<DataContextValue | null>(null);

function loadFavorites(): string[] {
  try {
    const saved = localStorage.getItem(FAVORITES_KEY);
    return saved ? JSON.parse(saved) : [];
  } catch {
    return [];
  }
}

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [matches, setMatches] = useState<Match[]>([]);
  const [leagues, setLeagues] = useState<League[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [apiStatus, setApiStatus] = useState<ApiStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [connected, setConnected] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(loadFavorites);
  const socketRef = useRef<Socket | null>(null);
  const hasData = useRef(false);

  useEffect(() => {
    // The backend (ftb_be) is at VITE_API_URL; empty = this site's own origin.
    // feed=2: after the first full snapshot the server sends only what
    // changed (feed:patch) — a few KB per update instead of ~600 KB.
    const options = { transports: ['websocket', 'polling'], query: { feed: '2' } };
    const socket = API_URL ? io(API_URL, options) : io(options);
    socketRef.current = socket;

    socket.on('connect', () => { setConnected(true); setFailed(false); });
    socket.on('disconnect', () => setConnected(false));
    // Only a failure before any data has arrived is a "failed" state; a drop
    // afterwards keeps the last snapshot on screen while the socket reconnects.
    socket.on('connect_error', () => { if (!hasData.current) setFailed(true); });

    // Maintenance switched on or off by an admin (see lib/maintenance.ts).
    socket.on('maintenance', (view: MaintenanceView) => reportMaintenance(view));

    // The last snapshot as the server numbered it, for applying patches.
    let current: { version: string; matches: Match[]; leagues: League[]; teams: Team[] } | null = null;

    socket.on('feed:update', (snapshot: FeedSnapshot & { version?: string }) => {
      hasData.current = true;
      current = snapshot.version ? { version: snapshot.version, matches: snapshot.matches, leagues: snapshot.leagues, teams: snapshot.teams } : null;
      setMatches(snapshot.matches);
      setLeagues(snapshot.leagues);
      setTeams(snapshot.teams);
      setApiStatus(snapshot.status);
      setLoading(false);
      setRefreshing(false);
      setFailed(false);
    });

    socket.on('feed:patch', (patch: FeedPatch) => {
      // Missed an update (or none yet): ask for the whole feed instead.
      if (!current || current.version !== patch.base) { socket.emit('feed:refresh'); return; }
      const byId = new Map(current.matches.map((m) => [m.id, m]));
      for (const m of patch.upsert) byId.set(m.id, m);
      const next = {
        version: patch.version,
        matches: patch.ids.map((id) => byId.get(id)).filter((m): m is Match => Boolean(m)),
        leagues: patch.leagues ?? current.leagues,
        teams: patch.teams ?? current.teams,
      };
      current = next;
      setMatches(next.matches);
      if (patch.leagues) setLeagues(next.leagues);
      if (patch.teams) setTeams(next.teams);
      setApiStatus(patch.status);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  // Tell the server which page this tab is on — the admin Overview counts a
  // tab on /match/:id as "watching". Re-sent on reconnect, since a new socket
  // starts out at "/".
  const { pathname } = useLocation();
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket) return;
    const report = () => socket.emit('presence:page', pathname);
    report();
    socket.on('connect', report);
    return () => { socket.off('connect', report); };
  }, [pathname]);

  // Ask the server for a fresh snapshot; it answers with feed:update even when
  // nothing changed. The spinner stops on that reply, or after a few seconds.
  const refresh = useCallback(async () => {
    const socket = socketRef.current;
    if (!socket) return;
    setRefreshing(true);
    socket.emit('feed:refresh');
    await new Promise<void>((resolve) => setTimeout(resolve, 4000));
    setRefreshing(false);
  }, []);

  const saveFavorites = useCallback((next: string[]) => {
    setFavorites(next);
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
    } catch (e) {
      console.warn('Could not save favorites to localStorage', e);
    }
  }, []);

  // Favourites saved before match ids became opaque ("rapid-…") are swapped
  // for the current id; ones whose match has left the feed are dropped.
  useEffect(() => {
    const legacy = favorites.filter((id) => id.startsWith('rapid-'));
    if (!legacy.length) return;
    let cancelled = false;
    Promise.all(legacy.map((id) => fetchMatchById(id).then((m) => m.id).catch(() => null)))
      .then((ids) => {
        if (cancelled) return;
        const renamed = new Map(legacy.map((id, i) => [id, ids[i]]));
        const next = favorites.flatMap((id) => (renamed.has(id) ? (renamed.get(id) ? [renamed.get(id)!] : []) : [id]));
        saveFavorites([...new Set(next)]);
      });
    return () => { cancelled = true; };
  }, [favorites, saveFavorites]);

  // Signed in: merge this browser's favourites into the account, then use the
  // account's list (which includes stars made in the app).
  const { user } = useAuth();
  const favRef = useRef(favorites);
  favRef.current = favorites;
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    api.post<{ match_id: string }[]>('/me/favorites/sync', { favorites: favRef.current })
      .then((list) => { if (!cancelled && Array.isArray(list)) saveFavorites(list.map((f) => f.match_id)); })
      .catch(() => { /* offline or older server — keep the local list */ });
    return () => { cancelled = true; };
  }, [user?.id, saveFavorites]);

  const toggleFavorite = useCallback((id: string) => {
    const on = !favRef.current.includes(id);
    saveFavorites(on ? [...favRef.current, id] : favRef.current.filter((f) => f !== id));
    if (!user) return;
    if (on) {
      const m = matches.find((x) => x.id === id);
      void api.put(`/me/favorites/${encodeURIComponent(id)}`, m ? {
        match_label: `${m.homeTeam.name} vs ${m.awayTeam.name}`, league: m.league.name, kickoff_at: m.startTime,
      } : {}).catch(() => {});
    } else {
      void api.delete(`/me/favorites/${encodeURIComponent(id)}`).catch(() => {});
    }
  }, [user, matches, saveFavorites]);

  const clearFavorites = useCallback(() => {
    saveFavorites([]);
    if (user) void api.delete('/me/favorites').catch(() => {});
  }, [user, saveFavorites]);

  const value = useMemo<DataContextValue>(() => ({
    matches,
    leagues,
    teams,
    apiStatus,
    loading,
    refreshing,
    failed,
    connected,
    refresh,
    favorites,
    isFavorite: (id) => favorites.includes(id),
    toggleFavorite,
    clearFavorites,
  }), [matches, leagues, teams, apiStatus, loading, refreshing, failed, connected, refresh, favorites, toggleFavorite, clearFavorites]);

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used inside <DataProvider>');
  return ctx;
}
