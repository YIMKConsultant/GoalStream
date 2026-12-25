import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.js';
import { useToast } from '../components/Toast.js';
import AuthCard from '../components/AuthCard.js';
import PasswordField from '../components/PasswordField.js';
import OtpStep from '../components/auth/OtpStep.js';
import { ApiError } from '../lib/client.js';
import type { AdminChallenge, User } from '../types.js';
import { usePageSeo } from '../lib/seo.js';

/**
 * Sign in. Admin accounts have a second step: after the right password a
 * 6-digit code is emailed (valid 2 minutes) and must be entered here before
 * the session starts.
 */
export default function Login() {
  usePageSeo('/login');
  const { login, verifyAdminCode, resendAdminCode } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  // Coming back from "Forgot password" pre-fills the email.
  const prefill = (location.state as { username?: string } | null)?.username ?? '';
  const [form, setForm] = useState({ username: prefill, password: '' });
  const [loading, setLoading] = useState(false);

  // Admin two-step sign-in (the challenge lives in memory only).
  const [challenge, setChallenge] = useState<{ id: string; emailHint: string; expiresAt: number; ttl: number } | null>(null);
  const [codeError, setCodeError] = useState('');
  const [resending, setResending] = useState(false);

  // Bounce back to wherever the sign-in was demanded from, if anywhere.
  const next = (location.state as { from?: string } | null)?.from ?? '/';

  const handle = (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [e.target.name]: e.target.value });

  const adoptChallenge = (c: AdminChallenge) => {
    setChallenge({ id: c.challenge, emailHint: c.email_hint, expiresAt: Date.now() + c.ttl_seconds * 1000, ttl: c.ttl_seconds });
    setCodeError('');
  };

  const done = (user: User) => {
    toast.success(`Welcome back, ${user.username}`);
    navigate(user.role === 'admin' && next === '/' ? '/admin' : next, { replace: true });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const r = await login(form.username.trim(), form.password);
      if ('two_factor' in r && 'challenge' in r) {
        adoptChallenge(r);
        setForm((f) => ({ ...f, password: '' }));   // not kept in memory for step 2
      } else done(r as User);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  };

  const verify = async (code: string) => {
    if (!challenge) return;
    setLoading(true);
    setCodeError('');
    try {
      done(await verifyAdminCode(challenge.id, code));
    } catch (err) {
      const e = err as ApiError;
      const c = e?.data?.code;
      if (c === 'CHALLENGE_EXPIRED' || c === 'CHALLENGE_INVALID') {
        toast.error(e);
        setChallenge(null);
      } else {
        setCodeError(e?.message ?? String(err));
        if (c === 'OTP_EXPIRED' || c === 'OTP_LOCKED') setChallenge((ch) => (ch ? { ...ch, expiresAt: Date.now() } : ch));
      }
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    if (!challenge) return;
    setResending(true);
    try {
      adoptChallenge(await resendAdminCode(challenge.id));
      toast.info('A new code is on its way');
    } catch (err) {
      const e = err as ApiError;
      if (e?.data?.code === 'CHALLENGE_EXPIRED') { toast.error(e); setChallenge(null); }
      else setCodeError(e?.message ?? String(err));
    } finally {
      setResending(false);
    }
  };

  if (challenge) {
    return (
      <AuthCard
        title="Admin verification"
        subtitle="Two-step sign-in: your password was right — now the code we emailed you."
      >
        <div className="flex items-center gap-2 mb-4 text-xs font-semibold text-green-300">
          <ShieldCheck size={15} /> Admin accounts always need a code
        </div>
        <OtpStep
          email={challenge.emailHint}
          expiresAt={challenge.expiresAt}
          ttlSeconds={challenge.ttl}
          error={codeError}
          busy={loading}
          resending={resending}
          onVerify={verify}
          onResend={resend}
          onBack={() => { setChallenge(null); setCodeError(''); }}
          submitLabel="Verify & sign in"
          backLabel="Back to sign in"
        />
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Sign in"
      subtitle="Welcome back to GoalStream"
      footer={
        <p className="text-white/60">
          No account?{' '}
          <Link to="/signup" className="text-brand-300 font-semibold hover:underline">Sign up</Link>
        </p>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="username" className="label">Username or email</label>
          <input
            id="username" name="username" value={form.username} onChange={handle}
            autoComplete="username" autoCapitalize="none" spellCheck={false} required
            className="input"
          />
        </div>

        <div>
          <PasswordField value={form.password} onChange={handle} autoComplete="current-password" />
          <div className="mt-2 text-right">
            <Link to="/forgot-password" className="text-sm text-brand-300 font-semibold hover:underline">Forgot password?</Link>
          </div>
        </div>

        <button type="submit" disabled={loading} className="btn-primary w-full py-3">
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </AuthCard>
  );
}
