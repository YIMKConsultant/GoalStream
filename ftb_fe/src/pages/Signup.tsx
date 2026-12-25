import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext.js';
import { useToast } from '../components/Toast.js';
import AuthCard from '../components/AuthCard.js';
import PasswordField from '../components/PasswordField.js';
import OtpStep from '../components/auth/OtpStep.js';
import { ApiError } from '../lib/client.js';
import { usePageSeo } from '../lib/seo.js';

type FieldErrors = Partial<Record<'username' | 'email', string>>;

/**
 * Sign up in two steps: the details, then the 6-digit code emailed to the
 * address (valid 2 minutes). The account exists only once the code is right.
 */
export default function Signup() {
  usePageSeo('/signup');
  const { signupStart, signupVerify } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [form, setForm] = useState({ username: '', email: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [otp, setOtp] = useState<{ email: string; expiresAt: number; ttl: number } | null>(null);
  const [codeError, setCodeError] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  const handle = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [e.target.name]: e.target.value });
    if (e.target.name in fieldErrors) setFieldErrors({ ...fieldErrors, [e.target.name]: undefined });
  };

  /** Ask the server for a code. Returns false (and shows why) when it refused. */
  const sendCode = async (): Promise<boolean> => {
    try {
      const r = await signupStart(form.username.trim(), form.email.trim(), form.password);
      setOtp({ email: r.email, expiresAt: Date.now() + r.ttl_seconds * 1000, ttl: r.ttl_seconds });
      setCodeError('');
      return true;
    } catch (err) {
      const e = err as ApiError;
      if (e?.data?.code === 'EMAIL_TAKEN') { setFieldErrors({ email: e.message }); setStep('details'); }
      else if (e?.data?.code === 'USERNAME_TAKEN') { setFieldErrors({ username: e.message }); setStep('details'); }
      else if (step === 'code') setCodeError(e?.message ?? String(err));
      else toast.error(err);
      return false;
    }
  };

  const submitDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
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
      const user = await signupVerify(otp.email, code);
      toast.success(`Welcome to GoalStream, ${user.username}`);
      navigate('/', { replace: true });
    } catch (err) {
      const e = err as ApiError;
      if (e?.data?.code === 'EMAIL_TAKEN') { setFieldErrors({ email: e.message }); setStep('details'); }
      else if (e?.data?.code === 'USERNAME_TAKEN') { setFieldErrors({ username: e.message }); setStep('details'); }
      else if (e?.data?.code === 'OTP_EXPIRED' || e?.data?.code === 'OTP_LOCKED') {
        setCodeError(e.message);
        setOtp((o) => (o ? { ...o, expiresAt: Date.now() } : o));   // stop the timer: Resend is now open
      } else setCodeError(e?.message ?? String(err));
    } finally {
      setLoading(false);
    }
  };

  const fieldError = (name: keyof FieldErrors) => fieldErrors[name] && (
    <p className="mt-1.5 text-sm text-red-300 flex items-center gap-1.5" role="alert">
      <AlertCircle size={14} className="shrink-0" /> {fieldErrors[name]}
    </p>
  );

  return (
    <AuthCard
      title={step === 'details' ? 'Create your account' : 'Check your email'}
      subtitle={step === 'details'
        ? 'Free — and you can watch more matches a day than as a guest.'
        : 'Enter the code to confirm your email and finish signing up.'}
      footer={
        <p className="text-white/60">
          Already have an account?{' '}
          <Link to="/login" className="text-brand-300 font-semibold hover:underline">Sign in</Link>
        </p>
      }
    >
      {step === 'code' && otp ? (
        <OtpStep
          email={otp.email}
          expiresAt={otp.expiresAt}
          ttlSeconds={otp.ttl}
          error={codeError}
          busy={loading}
          resending={resending}
          onVerify={verify}
          onResend={resend}
          onBack={() => { setStep('details'); setCodeError(''); }}
          submitLabel="Verify & create account"
        />
      ) : (
        <form onSubmit={submitDetails} className="space-y-4">
          <div>
            <label htmlFor="username" className="label">Username</label>
            <input
              id="username" name="username" value={form.username} onChange={handle}
              autoComplete="username" autoCapitalize="none" spellCheck={false}
              required minLength={3} maxLength={50} pattern="[A-Za-z0-9_.\-]+"
              title="Letters, numbers, dot, dash and underscore"
              aria-invalid={!!fieldErrors.username}
              className={`input ${fieldErrors.username ? 'border-red-500/70' : ''}`}
            />
            {fieldError('username')}
          </div>
          <div>
            <label htmlFor="email" className="label">Email</label>
            <input
              id="email" name="email" type="email" value={form.email} onChange={handle}
              autoComplete="email" autoCapitalize="none" spellCheck={false} required
              aria-invalid={!!fieldErrors.email}
              className={`input ${fieldErrors.email ? 'border-red-500/70' : ''}`}
            />
            {fieldError('email')}
          </div>

          <PasswordField
            value={form.password}
            onChange={handle}
            autoComplete="new-password"
            minLength={8}
            strength
            hint="At least 8 characters."
          />

          <button type="submit" disabled={loading} className="btn-primary w-full py-3">
            {loading ? 'Sending code…' : 'Continue'}
          </button>
          <p className="text-xs text-white/55 text-center">We'll email you a 6-digit code to confirm the address.</p>
          <p className="text-xs text-white/55 text-center leading-relaxed">
            By creating an account you confirm you are 16 or older and agree to the{' '}
            <Link to="/terms" target="_blank" className="text-brand-300 underline underline-offset-2">Terms of Use</Link>{' '}and{' '}
            <Link to="/privacy" target="_blank" className="text-brand-300 underline underline-offset-2">Privacy Policy</Link>.
          </p>
        </form>
      )}
    </AuthCard>
  );
}
