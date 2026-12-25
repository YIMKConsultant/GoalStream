import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, clearStoredSession, readToken, SIGNED_OUT_EVENT, TOKEN_KEY, USER_KEY } from '../lib/client.js';
import type { AdminChallenge, OtpSent, User } from '../types.js';

/**
 * Who is signed in, if anyone.
 *
 * Signing in is optional for browsing. An account gives a bigger daily watch
 * limit than a guest has, favourites synced with the app, and (for admins)
 * the console at /admin.
 */

interface AuthContextValue {
  user: User | null;
  /** Signs in — or, for an admin, returns the code step (AdminChallenge). */
  login: (username: string, password: string) => Promise<User | AdminChallenge>;
  /** Admin step 2: the 6-digit code from the email. */
  verifyAdminCode: (challenge: string, code: string) => Promise<User>;
  resendAdminCode: (challenge: string) => Promise<AdminChallenge>;
  /** Step 1 of sign-up: checks the username/email and emails a 6-digit code. */
  signupStart: (username: string, email: string, password: string) => Promise<OtpSent>;
  /** Step 2: confirm the code — creates the account and signs in. */
  signupVerify: (email: string, code: string) => Promise<User>;
  /** Signs out and reloads; `goTo` picks the page to land on. */
  logout: (goTo?: string) => Promise<void>;
  refreshUser: () => Promise<User | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Full page reload after signing out; admin pages go to the home page. */
function reloadSignedOut(goTo?: string) {
  if (goTo) window.location.replace(goTo);
  else if (window.location.pathname.startsWith('/admin')) window.location.replace('/');
  else window.location.reload();
}

/** The cached account — only while a token is stored alongside it. */
function readStoredUser(): User | null {
  if (!readToken()) return null;
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; }
}

function store(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* storage blocked — the session lasts until the tab closes */ }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(readStoredUser);

  /** Persist a {access_token, user} response and put the app in a signed-in state. */
  const adopt = useCallback((data: { access_token: string; user: User }) => {
    store(TOKEN_KEY, data.access_token);
    store(USER_KEY, JSON.stringify(data.user));
    setUser(data.user);
    return data.user;
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const r = await api.post<{ access_token: string; user: User } | AdminChallenge>('/auth/login', { username, password });
    return 'two_factor' in r && r.two_factor ? r : adopt(r as { access_token: string; user: User });
  }, [adopt]);

  const verifyAdminCode = useCallback(async (challenge: string, code: string) =>
    adopt(await api.post('/auth/login/verify', { challenge, code })), [adopt]);

  const resendAdminCode = useCallback((challenge: string) =>
    api.post<AdminChallenge>('/auth/login/resend', { challenge }), []);

  const signupStart = useCallback((username: string, email: string, password: string) =>
    api.post<OtpSent>('/auth/signup/start', { username, email, password }), []);

  const signupVerify = useCallback(async (email: string, code: string) =>
    adopt(await api.post('/auth/signup/verify', { email, code })), [adopt]);

  /**
   * Sign out (every kind of account, admins included): the server deletes
   * this session's row (so the token is dead everywhere), the token and
   * cached account are deleted from this browser, then the page reloads so
   * nothing from the signed-in state is left in memory. Admin pages reload
   * onto the home page. The local copy is deleted even if the server can't
   * be reached.
   */
  const logout = useCallback(async (goTo?: string) => {
    if (readToken()) {
      try { await api.post('/auth/logout'); } catch { /* offline — still sign out here */ }
    }
    clearStoredSession();
    setUser(null);
    reloadSignedOut(goTo);
  }, []);

  // Any request the server rejects with 401 deletes the token (lib/client.ts);
  // follow it here so the UI shows signed out at once.
  useEffect(() => {
    const onSignedOut = () => setUser(null);
    // Signing out in one tab signs out (and reloads) the other open tabs too.
    const onStorage = (e: StorageEvent) => {
      if (e.key === TOKEN_KEY && e.oldValue && !e.newValue) { setUser(null); reloadSignedOut(); }
    };
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  /**
   * Re-read the account from the server. The stored copy is a snapshot from
   * sign-in time and goes stale as soon as an admin changes a role. Runs on
   * every page load: a token the server rejects (401) is deleted by
   * lib/client.ts and the page shows signed out.
   */
  const refreshUser = useCallback(async () => {
    if (!readToken()) { setUser(null); return null; }
    try {
      const fresh = await api.get<User>('/auth/me');
      store(USER_KEY, JSON.stringify(fresh));
      setUser(fresh);
      return fresh;
    } catch (err: any) {
      // Only an explicit rejection signs out — a server that is merely down
      // should not throw the user out of their session.
      if (err?.status === 401) { clearStoredSession(); setUser(null); }
      return null;
    }
  }, []);

  useEffect(() => { void refreshUser(); }, [refreshUser]);

  const value = useMemo(
    () => ({ user, login, verifyAdminCode, resendAdminCode, signupStart, signupVerify, logout, refreshUser }),
    [user, login, verifyAdminCode, resendAdminCode, signupStart, signupVerify, logout, refreshUser],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
