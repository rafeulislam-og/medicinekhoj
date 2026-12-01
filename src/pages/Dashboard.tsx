import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useLang } from '@/lib/i18n';
import { db } from '@/lib/db';
import { MODULES } from '@/lib/modules';
import { expiryInfo, occurrencesOn, type ScheduleLike } from '@/lib/schedule';
import { Card, Icon, Pill, useAsync, btn, inputCls } from '@/components/ui';

const GROUPED_KEYS: readonly { title: string; keys: string[] }[] = [
  { title: 'Discover & Understand', keys: ['lens', 'find', 'guide'] },
  { title: 'Personal Health Organization', keys: ['script', 'reminders', 'expiry'] },
  { title: 'Language, Safety & Comparison', keys: ['translate', 'safe', 'compare'] },
];

export default function Dashboard() {
  const { user, profile } = useAuth();
  const { t } = useLang();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const stats = useAsync(async () => {
    if (!user) return null;
    const [inv, sch, rx] = await Promise.all([
      db.list<{ expiry_date: string }>('medicine_inventory'),
      db.list<ScheduleLike>('medicine_schedules'),
      db.list('prescriptions'),
    ]);
    const now = new Date();
    const exp = inv.map((i) => expiryInfo(i.expiry_date, now).state);
    return {
      expired: exp.filter((s) => s === 'expired').length,
      expiring: exp.filter((s) => s === 'expiring').length,
      dosesToday: sch.reduce((n, s) => n + occurrencesOn(s, now).length, 0),
      prescriptions: rx.length,
      items: inv.length,
    };
  }, [user?.id]);

  const byKey = new Map(MODULES.map((m) => [m.key, m]));

  return (
    <div className="grid gap-8">
      {/* Warm editorial workspace header (zero POS dark box) */}
      <div className="mk-hero-mesh rounded-3xl border border-emerald-200/80 p-6 shadow-soft sm:p-8 animate-rise">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white px-3 py-1 text-xs font-semibold text-emerald-800">
            <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
            <span>{user ? `${t('Dashboard')} · ${profile?.role ?? 'user'}` : 'Personal Medicine Workspace'}</span>
          </span>
          <span className="text-xs font-medium text-navy-500">MedicineKhoj</span>
        </div>

        <h1 className="mt-3 font-display text-2xl font-semibold tracking-tight text-navy-900 sm:text-4xl">
          {user
            ? `Welcome${profile?.full_name ? `, ${profile.full_name.trim()}` : ''}`
            : t('Find Medicines. Understand Medicines. Manage Medicines.')}
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-navy-600 sm:text-base">
          Search catalogue medicines, check interactions or compare formulations, or open your private medicine records.
        </p>

        <form
          className="mt-6 flex max-w-xl flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm sm:flex-row sm:items-center"
          onSubmit={(e) => {
            e.preventDefault();
            nav(`/app/guide?q=${encodeURIComponent(q)}`);
          }}
          role="search"
        >
          <div className="relative flex-1">
            <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-navy-500" />
            <input
              className={`${inputCls} border-none pl-11 shadow-none focus:ring-0`}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('Search by brand or generic name')}
              aria-label={t('Find a medicine')}
            />
          </div>
          <button className={btn.primary} type="submit">{t('Search')}</button>
        </form>
      </div>

      {user && stats.data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ['Doses today', stats.data.dosesToday, '/app/reminders', 'bell'],
            ['Prescriptions', stats.data.prescriptions, '/app/script', 'file'],
            ['Expiring soon', stats.data.expiring, '/app/expiry', 'alert'],
            ['Expired', stats.data.expired, '/app/expiry', 'box'],
          ].map(([label, n, to, icon]) => (
            <Link
              key={label as string}
              to={to as string}
              className="group rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-soft"
            >
              <div className="flex items-center justify-between">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Icon name={icon as string} className="h-4 w-4" />
                </span>
                <span className="text-xs font-medium text-navy-400 group-hover:text-emerald-700">View →</span>
              </div>
              <p className="mt-3 font-display text-3xl font-semibold text-navy-900">{n}</p>
              <p className="text-xs font-medium text-navy-500">{t(label as string)}</p>
            </Link>
          ))}
        </div>
      )}

      {!user && (
        <Card className="flex flex-wrap items-center justify-between gap-4 border-emerald-200/70 bg-mint-50/70">
          <div className="space-y-0.5">
            <p className="font-display text-base font-semibold text-navy-900">Keep your personal records private</p>
            <p className="text-sm text-navy-600">Sign in to save prescriptions, reminder schedules, expiry dates, and safety checks privately.</p>
          </div>
          <Link to="/auth" className={btn.primary}>{t('Sign in')}</Link>
        </Card>
      )}

      <div className="grid gap-7">
        {GROUPED_KEYS.map((group) => (
          <section key={group.title}>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-emerald-800">{group.title}</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {group.keys.map((key) => {
                const m = byKey.get(key);
                if (!m) return null;
                return (
                  <Link
                    key={m.key}
                    to={m.path}
                    className="group flex gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card transition duration-150 hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-soft"
                  >
                    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/70 transition group-hover:bg-emerald-800 group-hover:text-white">
                      <Icon name={m.icon} />
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 font-display text-lg font-semibold text-navy-900">
                        {m.title}
                        {m.auth && <Pill>Private</Pill>}
                      </span>
                      <span className="mt-1 block text-sm leading-snug text-navy-500">{m.desc}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
