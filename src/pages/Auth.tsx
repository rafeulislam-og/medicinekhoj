import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { useLang } from '@/lib/i18n';
import { Card, ErrorBox, Field, Notice, btn, inputCls } from '@/components/ui';

type AuthMode = 'in' | 'up' | 'forgot' | 'reset';

function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/auth')) return '/app';
  return raw;
}

export default function Auth() {
  const {
    user,
    configured,
    recoveryMode,
    authNotice,
    authError,
    signIn,
    signUp,
    resendConfirmation,
    requestPasswordReset,
    updatePassword,
    clearAuthMessages,
  } = useAuth();
  const { t } = useLang();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const nextPath = safeNextPath(params.get('next'));

  const initialMode = (): AuthMode => {
    const m = params.get('mode');
    if (m === 'reset' || recoveryMode) return 'reset';
    if (m === 'forgot') return 'forgot';
    if (m === 'up') return 'up';
    return 'in';
  };

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [f, setF] = useState({
    email: '',
    password: '',
    confirmPassword: '',
    name: '',
    role: 'user' as 'user' | 'pharmacy',
  });
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (recoveryMode) setMode('reset');
  }, [recoveryMode]);

  if (user && mode !== 'reset' && !recoveryMode) {
    return <Navigate to={nextPath} replace />;
  }

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErr('');
    setInfo('');
    setPendingConfirmEmail(null);
    clearAuthMessages();
  };

  const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  const submitSignInOrUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setInfo('');
    clearAuthMessages();

    const email = f.email.trim();
    if (!validEmail(email)) {
      setErr('Please enter a valid email address.');
      return;
    }
    if (mode === 'up' && !f.name.trim()) {
      setErr('Please enter your full name.');
      return;
    }
    if (!f.password) {
      setErr('Please enter your password.');
      return;
    }

    setBusy(true);
    if (mode === 'in') {
      const r = await signIn(email, f.password);
      setBusy(false);
      if (r) setErr(r);
      else nav(nextPath, { replace: true });
      return;
    }

    const res = await signUp(email, f.password, f.name.trim(), f.role);
    setBusy(false);
    if (res.error) {
      setErr(res.error);
    } else if (res.needsConfirmation) {
      setPendingConfirmEmail(email);
      setInfo(`Account created! Please check ${email} and click the confirmation link to activate your account.`);
    } else {
      nav(nextPath, { replace: true });
    }
  };

  const handleResend = async () => {
    if (!pendingConfirmEmail) return;
    setBusy(true);
    setErr('');
    const r = await resendConfirmation(pendingConfirmEmail);
    setBusy(false);
    if (r) setErr(r);
    else setInfo(`A new confirmation email has been sent to ${pendingConfirmEmail}.`);
  };

  const submitForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setInfo('');
    const email = f.email.trim();
    if (!validEmail(email)) {
      setErr('Please enter a valid email address.');
      return;
    }
    setBusy(true);
    const r = await requestPasswordReset(email);
    setBusy(false);
    if (r) setErr(r);
    else setInfo(`If an account exists for ${email}, a password reset link has been sent. Check your inbox.`);
  };

  const submitReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setInfo('');
    if (f.password.length < 8) {
      setErr('Password must be at least 8 characters.');
      return;
    }
    if (f.password !== f.confirmPassword) {
      setErr('Passwords do not match.');
      return;
    }
    setBusy(true);
    const r = await updatePassword(f.password);
    setBusy(false);
    if (r) setErr(r);
    else {
      setInfo('Your password has been updated.');
      setTimeout(() => nav('/app', { replace: true }), 900);
    }
  };

  const title = {
    in: t('Sign in'),
    up: t('Sign up'),
    forgot: 'Reset password',
    reset: 'Set new password',
  }[mode];

  return (
    <div className="mx-auto max-w-md px-4 py-10 sm:py-16">
      <Card>
        <h1 className="font-display text-2xl font-semibold">{title}</h1>

        {!configured && (
          <div className="mt-3">
            <ErrorBox message="Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local." />
          </div>
        )}
        {authError && <div className="mt-3"><ErrorBox message={authError} /></div>}
        {authNotice && <div className="mt-3"><Notice>{authNotice}</Notice></div>}

        {pendingConfirmEmail ? (
          <div className="mt-5 grid gap-4">
            {info && <Notice>{info}</Notice>}
            {err && <ErrorBox message={err} />}
            <button type="button" className={btn.secondary} disabled={busy} onClick={handleResend}>
              {busy ? 'Sending…' : 'Resend confirmation email'}
            </button>
            <button type="button" className={btn.primary} onClick={() => switchMode('in')}>
              {t('Sign in')}
            </button>
          </div>
        ) : mode === 'forgot' ? (
          <form onSubmit={submitForgot} noValidate className="mt-5 grid gap-4">
            <Field label="Email" hint="We will email you a secure link to choose a new password.">
              <input
                required
                type="email"
                className={inputCls}
                value={f.email}
                onChange={(e) => setF({ ...f, email: e.target.value })}
                autoComplete="email"
              />
            </Field>
            {err && <ErrorBox message={err} />}
            {info && <Notice>{info}</Notice>}
            <button className={btn.primary} disabled={busy}>
              {busy ? 'Sending…' : 'Send reset link'}
            </button>
            <button
              type="button"
              className="min-h-[44px] text-left text-sm font-medium text-emerald-800 underline"
              onClick={() => switchMode('in')}
            >
              Back to {t('Sign in')}
            </button>
          </form>
        ) : mode === 'reset' ? (
          <form onSubmit={submitReset} noValidate className="mt-5 grid gap-4">
            {!user && (
              <Notice tone="warn">
                Open this page from the password-reset link sent to your email so your session is authorized to update the password.
              </Notice>
            )}
            <Field label="New password" hint="At least 8 characters">
              <input
                required
                type="password"
                className={inputCls}
                value={f.password}
                onChange={(e) => setF({ ...f, password: e.target.value })}
                autoComplete="new-password"
              />
            </Field>
            <Field label="Confirm new password">
              <input
                required
                type="password"
                className={inputCls}
                value={f.confirmPassword}
                onChange={(e) => setF({ ...f, confirmPassword: e.target.value })}
                autoComplete="new-password"
              />
            </Field>
            {err && <ErrorBox message={err} />}
            {info && <Notice>{info}</Notice>}
            <button className={btn.primary} disabled={busy || !user}>
              {busy ? 'Updating…' : 'Update password'}
            </button>
            <button
              type="button"
              className="min-h-[44px] text-left text-sm font-medium text-emerald-800 underline"
              onClick={() => switchMode('in')}
            >
              Back to {t('Sign in')}
            </button>
          </form>
        ) : (
          <>
            <form onSubmit={submitSignInOrUp} noValidate className="mt-5 grid gap-4">
              {mode === 'up' && (
                <Field label="Full name">
                  <input
                    required
                    className={inputCls}
                    value={f.name}
                    onChange={(e) => setF({ ...f, name: e.target.value })}
                    autoComplete="name"
                  />
                </Field>
              )}
              <Field label="Email">
                <input
                  required
                  type="email"
                  className={inputCls}
                  value={f.email}
                  onChange={(e) => setF({ ...f, email: e.target.value })}
                  autoComplete="email"
                />
              </Field>
              <Field label="Password" hint={mode === 'up' ? 'At least 8 characters' : undefined}>
                <input
                  required
                  type="password"
                  className={inputCls}
                  value={f.password}
                  onChange={(e) => setF({ ...f, password: e.target.value })}
                  autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                />
              </Field>
              {mode === 'up' && (
                <Field label="Account type">
                  <select
                    className={inputCls}
                    value={f.role}
                    onChange={(e) => setF({ ...f, role: e.target.value as 'user' | 'pharmacy' })}
                  >
                    <option value="user">Personal</option>
                    <option value="pharmacy">Pharmacy owner</option>
                  </select>
                </Field>
              )}
              {err && <ErrorBox message={err} />}
              {info && <Notice>{info}</Notice>}
              <button className={btn.primary} disabled={busy}>
                {busy ? (mode === 'in' ? 'Signing in…' : 'Creating account…') : mode === 'in' ? t('Sign in') : t('Sign up')}
              </button>
            </form>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                className="min-h-[44px] text-sm font-medium text-emerald-800 underline"
                onClick={() => switchMode(mode === 'in' ? 'up' : 'in')}
              >
                {mode === 'in' ? 'New here? Create an account' : 'Already registered? Sign in'}
              </button>
              {mode === 'in' && (
                <button
                  type="button"
                  className="min-h-[44px] text-sm font-medium text-navy-700 underline"
                  onClick={() => switchMode('forgot')}
                >
                  Forgot password?
                </button>
              )}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
