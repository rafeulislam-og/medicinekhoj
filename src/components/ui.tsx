import { cloneElement, isValidElement, useCallback, useEffect, useId, useState, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useLang } from '@/lib/i18n';

const PATHS: Record<string, string> = {
  scan: 'M3 7V5a2 2 0 012-2h2M17 3h2a2 2 0 012 2v2M21 17v2a2 2 0 01-2 2h-2M7 21H5a2 2 0 01-2-2v-2M7 12h10',
  pin: 'M12 21s-7-6.2-7-11a7 7 0 1114 0c0 4.8-7 11-7 11zM12 12a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  book: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2V5zM4 19a2 2 0 002 2h13',
  file: 'M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5M9 13h6M9 17h4',
  bell: 'M6 8a6 6 0 1112 0c0 7 3 8 3 8H3s3-1 3-8M10 21a2 2 0 004 0',
  box: 'M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8',
  lang: 'M4 5h8M8 3v2M5 9c1 3 3 5 6 6M11 9c-1 3-3 5-6 6M13 21l4-10 4 10M14.5 18h5',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3zM9 12l2 2 4-4',
  scale: 'M12 3v18M5 7h14M5 7l-3 7a3 3 0 006 0L5 7zM19 7l-3 7a3 3 0 006 0l-3-7z',
  check: 'M5 12l5 5L20 7',
  x: 'M6 6l12 12M18 6L6 18',
  menu: 'M4 7h16M4 12h16M4 17h16',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-4.3-4.3',
  camera: 'M4 8a2 2 0 012-2h2l1.5-2h5L16 6h2a2 2 0 012 2v10a2 2 0 01-2 2H6a2 2 0 01-2-2V8zM12 17a4 4 0 100-8 4 4 0 000 8z',
  upload: 'M12 16V4M7 9l5-5 5 5M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2',
  home: 'M3 11l9-8 9 8M5 10v10h14V10',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  store: 'M4 9l1.5-5h13L20 9M4 9a2.5 2.5 0 005 0 2.5 2.5 0 006 0 2.5 2.5 0 005 0M5 11v9h14v-9',
  alert: 'M12 3l10 18H2L12 3zM12 10v5M12 18v.5',
  nav: 'M3 11l18-8-8 18-2-8-8-2z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  plus: 'M12 5v14M5 12h14',
};
export function Icon({ name, className = 'h-5 w-5' }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={PATHS[name] ?? PATHS.check} />
    </svg>
  );
}

export type Verification = 'verified' | 'source_listed' | 'unverified';
export function VerifyBadge({ status }: { status: Verification | string | null | undefined }) {
  const { t } = useLang();
  const s = (status as Verification) ?? 'unverified';
  const cfg = {
    verified: ['bg-emerald-700 text-white shadow-sm', 'check', 'Verified'],
    source_listed: ['bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200', 'file', 'Source-listed'],
    unverified: ['bg-amber-50 text-amber-900 ring-1 ring-amber-200', 'alert', 'Unverified'],
  }[s] ?? ['bg-amber-50 text-amber-900 ring-1 ring-amber-200', 'alert', 'Unverified'];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${cfg[0]}`}>
      <Icon name={cfg[1]} className="h-3.5 w-3.5" />{t(cfg[2])}
    </span>
  );
}

export function Pill({ tone = 'mint', children }: { tone?: 'mint' | 'red' | 'amber' | 'navy' | 'green'; children: ReactNode }) {
  const c = {
    mint: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/80',
    red: 'bg-red-50 text-red-800 ring-1 ring-red-200',
    amber: 'bg-amber-50 text-amber-900 ring-1 ring-amber-200',
    navy: 'bg-slate-800 text-white',
    green: 'bg-emerald-700 text-white',
  }[tone];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${c}`}>{children}</span>;
}

export const btn = {
  primary: 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 py-2.5 text-sm font-semibold text-white shadow-soft transition duration-150 hover:bg-emerald-900 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50',
  secondary: 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-navy-800 shadow-sm transition duration-150 hover:border-emerald-300 hover:bg-mint-50 active:scale-[0.99] disabled:opacity-50',
  danger: 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-700 transition duration-150 hover:bg-red-50 active:scale-[0.99]',
};
export const inputCls = 'min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-navy-900 shadow-sm transition placeholder:text-navy-500/65 focus:border-emerald-600 focus:outline-none focus:ring-4 focus:ring-emerald-600/15';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card sm:rounded-3xl sm:p-6 ${className}`}>{children}</div>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  const { t } = useLang();
  const autoId = useId();
  const isDirectControl = isValidElement(children) && (typeof children.type === 'string' ? ['input', 'select', 'textarea'].includes(children.type) : true);
  if (isDirectControl) {
    const el = children as ReactElement<Record<string, unknown>>;
    const id = (el.props.id as string | undefined) ?? autoId;
    const hintId = hint ? `${id}-hint` : undefined;
    return (
      <div className="block text-sm">
        <label htmlFor={id} className="mb-1.5 block font-medium text-navy-700">{t(label)}</label>
        {cloneElement(el, { id, ...(hintId ? { 'aria-describedby': hintId } : {}) })}
        {hint && <span id={hintId} className="mt-1.5 block text-xs text-navy-500">{hint}</span>}
      </div>
    );
  }
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block font-medium text-navy-700">{t(label)}</span>
      {children}
      {hint && <span className="mt-1.5 block text-xs text-navy-500">{hint}</span>}
    </label>
  );
}

export function PageHeader({ icon, title, subtitle }: { icon: string; title: string; subtitle: string }) {
  const { t } = useLang();
  return (
    <div className="mb-6 flex items-start gap-4 border-b border-slate-200/80 pb-5 animate-rise">
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/80 shadow-sm"><Icon name={icon} className="h-6 w-6" /></span>
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-navy-900 sm:text-3xl">{t(title)}</h1>
        <p className="mt-1 max-w-2xl text-sm text-navy-500 sm:text-base">{subtitle}</p>
      </div>
    </div>
  );
}

export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return <div aria-hidden="true" className={`mk-skeleton rounded-lg ${className}`} />;
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  const { t } = useLang();
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-10 text-sm text-navy-500 animate-fade">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-mint-300 border-t-emerald-700" />{t(label)}…
    </div>
  );
}

export function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="rounded-3xl border border-dashed border-emerald-700/25 bg-mint-50/60 px-6 py-12 text-center animate-fade">
      <svg viewBox="0 0 64 64" className="mx-auto mb-3 h-14 w-14" aria-hidden="true"><g transform="rotate(-35 32 32)"><rect x="10" y="22" width="44" height="20" rx="10" fill="#cdeede" /><path d="M32 22h12a10 10 0 010 20H32z" fill="#27b98a" /></g></svg>
      <p className="font-display text-xl font-semibold text-navy-900">{title}</p>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-navy-500">{text}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useLang();
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm text-red-900">
      <span className="min-w-0 break-words">{message}</span>
      {onRetry && <button className={btn.danger} onClick={onRetry}>{t('Retry')}</button>}
    </div>
  );
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }) {
  const c = tone === 'warn'
    ? 'border-amber-200 bg-amber-50/80 text-amber-950'
    : 'border-emerald-200 bg-mint-50 text-emerald-950';
  return <div className={`rounded-2xl border px-4 py-3.5 text-sm leading-relaxed ${c}`}>{children}</div>;
}

export function SignInPrompt() {
  const { t } = useLang();
  return <EmptyState title={t('Sign in')} text="Create a free account to save your records privately." action={<Link to="/auth" className={btn.primary}>{t('Sign in')}</Link>} />;
}

/** Tiny async helper: runs fn on mount/deps, exposes loading + error + reload. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(() => { setLoading(true); setError(null); fn().then(setData).catch((e) => setError(e.message ?? 'Error')).finally(() => setLoading(false)); }, deps);
  useEffect(run, [run]);
  return { data, loading, error, reload: run, setData };
}
