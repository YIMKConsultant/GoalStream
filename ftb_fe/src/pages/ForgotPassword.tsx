import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { api, ApiError } from '../lib/client.js';
import { useToast } from '../components/Toast.js';
import AuthCard from '../components/AuthCard.js';
import PasswordField from '../components/PasswordField.js';
import OtpStep from '../components/auth/OtpStep.js';
import type { OtpSent } from '../types.js';
import { usePageSeo } from '../lib/seo.js';

type Step = 'email' | 'code' | 'password';

/**
 * Forgot password: email → 6-digit code (2 minutes) → new password, typed
 * twice. The server then signs the account out everywhere and emails a notice.
 */
export default function ForgotPassword() {
  usePageSeo('/forgot-password');
  const navigate = useNavigate();
  const toast = useToast();

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [otp, setOtp] = useState<{ email: string; expiresAt: number; ttl: number } | null>(null);
  const [codeError, setCodeError] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [pw, setPw] = useState({ next: '', confirm: '' });
  const [pwError, setPwError] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  const sendCode = async (): Promise<boolean> => {
    try {
      const r = await api.post<OtpSent>('/auth/password/forgot', { email: email.trim() });
      setOtp({ email: r.email, expiresAt: Date.now() + r.ttl_seconds * 1000, ttl: r.ttl_seconds });
      setCodeError('');
      return true;
    } catch (err) {
      const e = err as ApiError;
      if (step === 'code') setCodeError(e?.message ?? String(err));
      else setEmailError(e?.message ?? String(err));
      return false;
    }
  };

  const submitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setEmailError('');
    if (await sendCode()) setStep('code');
    setLoading(false);
  };

  const resend = async () => {
    setResending(true);
    if (await sendCode()) toast.info('A new code is on its way');
    setResending(false);
  };

  const verify = async (code: string) => {
    if (!otp) return;
    setLoading(true);
    setCodeError('');
    try {
      const r = await api.post<{ reset_token: string }>('/auth/password/verify', { email: otp.email, code });
      setResetToken(r.reset_token);
      setStep('password');
    } catch (err) {
      const e = err as ApiError;
      setCodeError(e?.message ?? String(err));
      if (e?.data?.code === 'OTP_EXPIRED' || e?.data?.code === 'OTP_LOCKED') {
        setOtp((o) => (o ? { ...o, expiresAt: Date.now() } : o));
      }
    } finally {
      setLoading(false);
    }
  };

  const mismatch = pw.confirm.length > 0 && pw.next !== pw.confirm;

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.next !== pw.confirm) { setPwError("The two passwords don't match"); return; }
    setLoading(true);
    setPwError('');
    try {
      await api.post('/auth/password/reset', {
        email: otp?.email ?? email.trim(), reset_token: resetToken, new_password: pw.next, confirm_password: pw.confirm,
      });
      toast.success('Password updated — sign in with your new password');
      navigate('/login', { replace: true, state: { username: otp?.email } });
    } catch (err) {
      const e = err as ApiError;
      if (e?.data?.code === 'RESET_EXPIRED') {
        toast.error(e);
        setStep('email');
        setResetToken('');
      } else setPwError(e?.message ?? String(err));
    } finally {
      setLoading(false);
    }
  };

  const titles: Record<Step, [string, string]> = {
    email: ['Forgot your password?', "Enter your account's email and we'll send you a 6-digit code."],
    code: ['Check your email', 'Enter the code to continue.'],
    password: ['Choose a new password', 'Type it twice to make sure it is right.'],
  };

  return (
    <AuthCard
      title={titles[step][0]}
      subtitle={titles[step][1]}
      footer={
        <p className="text-white/60">
          Remembered it?{' '}
          <Link to="/login" className="text-brand-300 font-semibold hover:underline">Sign in</Link>
        </p>
      }
    >
      {step === 'email' && (
        <form onSubmit={submitEmail} className="space-y-4">
          <div>
            <label htmlFor="email" className="label">Email</label>
            <input
              id="email" type="email" value={email}
              onChange={(e) => { setEmail(e.target.value); setEmailError(''); }}
              autoComplete="email" autoCapitalize="none" spellCheck={false} required autoFocus
              aria-invalid={!!emailError}
              className={`input ${emailError ? 'border-red-500/70' : ''}`}
            />
            {emailError && (
              <p className="mt-1.5 text-sm text-red-300 flex items-center gap-1.5" role="alert">
                <AlertCircle size={14} className="shrink-0" /> {emailError}
              </p>
            )}
          </div>
          <button type="submit" disabled={loading} className="btn-primary w-full py-3">
            {loading ? 'Sending code…' : 'Send code'}
          </button>
        </form>
      )}

      {step === 'code' && otp && (
        <OtpStep
          email={otp.email}
          expiresAt={otp.expiresAt}
          ttlSeconds={otp.ttl}
          error={codeError}
          busy={loading}
          resending={resending}
          onVerify={verify}
          onResend={resend}
          onBack={() => { setStep('email'); setCodeError(''); }}
          submitLabel="Continue"
        />
      )}

      {step === 'password' && (
        <form onSubmit={submitPassword} className="space-y-4">
          <div className="flex items-center gap-2 rounded-xl bg-green-500/10 ring-1 ring-green-500/25 px-4 py-2.5 text-sm text-green-300">
            <CheckCircle2 size={16} /> Email confirmed
          </div>
          <PasswordField
            name="new-password" label="New password" value={pw.next}
            onChange={(e) => { setPw({ ...pw, next: e.target.value }); setPwError(''); }}
            autoComplete="new-password" minLength={8} strength hint="At least 8 characters."
          />
          <div>
            <PasswordField
              name="confirm-password" label="Confirm new password" value={pw.confirm}
              onChange={(e) => { setPw({ ...pw, confirm: e.target.value }); setPwError(''); }}
              autoComplete="new-password" minLength={8}
            />
            {(mismatch || pwError) && (
              <p className="mt-1.5 text-sm text-red-300 flex items-center gap-1.5" role="alert">
                <AlertCircle size={14} className="shrink-0" /> {pwError || "The two passwords don't match"}
              </p>
            )}
          </div>
          <button type="submit" disabled={loading || mismatch} className="btn-primary w-full py-3 disabled:opacity-50">
            {loading ? 'Saving…' : 'Update password'}
          </button>
          <p className="text-xs text-white/55 text-center">You'll be signed out on every device and can sign in with the new password.</p>
        </form>
      )}
    </AuthCard>
  );
}
