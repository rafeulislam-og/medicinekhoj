import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useLang } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import { MODULES } from '@/lib/modules';
import { useDocumentMeta } from '@/lib/seo';
import { ErrorBox, Icon, btn } from './ui';

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2.5 group" aria-label="MedicineKhoj home">
      <svg viewBox="0 0 64 64" className="h-9 w-9 shrink-0 transition duration-200 group-hover:scale-105" aria-hidden="true">
        <rect width="64" height="64" rx="16" fill={light ? '#e6f6ef' : '#0b5d45'} />
        <g transform="rotate(-40 32 32)">
          <rect x="12" y="22" width="40" height="20" rx="10" fill={light ? '#0b5d45' : '#e6f6ef'} />
          <path d="M32 22h10a10 10 0 010 20H32z" fill="#27b98a" />
        </g>
      </svg>
      <span className={`font-display text-xl font-semibold tracking-tight ${light ? 'text-white' : 'text-navy-900'}`}>
        Medicine<span className={light ? 'text-mint-300' : 'text-emerald-700'}>Khoj</span>
      </span>
    </Link>
  );
}

function LangToggle() {
  const { lang, setLang } = useLang();
  return (
    <button
      onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}
      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-navy-800 shadow-sm transition hover:border-emerald-300 hover:bg-mint-50"
      aria-label="Switch language"
    >
      {lang === 'en' ? 'বাংলা' : 'EN'}
    </button>
  );
}

function Footer() {
  const { t } = useLang();
  const link = 'text-sm text-slate-300 transition hover:text-white';
  return (
    <footer className="border-t border-slate-200 bg-navy-950 text-slate-200">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <Logo light />
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-slate-400">
            {t('Find Medicines. Understand Medicines. Manage Medicines.')}
          </p>
          <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-900/50 px-3.5 py-1.5 text-xs font-semibold tracking-wider text-mint-100">
            <span>{t('Developed by Rafeul')}</span>
            <span aria-hidden="true">·</span>
            <span>DEVELOPED BY RAFEUL</span>
          </div>
        </div>
        <nav className="grid content-start gap-2.5" aria-label="Explore">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Platform</p>
          <Link className={link} to="/app/guide">{t('Medicines')}</Link>
          <Link className={link} to="/app/lens">MediLens</Link>
          <Link className={link} to="/app/find">MediFind</Link>
          <Link className={link} to="/app/safe">MediSafe</Link>
          <Link className={link} to="/app/compare">MediCompare</Link>
        </nav>
        <nav className="grid content-start gap-2.5" aria-label="Footer">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Company</p>
          <Link className={link} to="/about">{t('About')}</Link>
          <Link className={link} to="/faq">FAQ</Link>
          <Link className={link} to="/contact">{t('Contact')}</Link>
          <Link className={link} to="/app">{t('Dashboard')}</Link>
        </nav>
        <nav className="grid content-start gap-2.5" aria-label="Legal">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Trust & Legal</p>
          <Link className={link} to="/disclaimer">{t('Medical Disclaimer')}</Link>
          <Link className={link} to="/privacy">{t('Privacy Policy')}</Link>
          <Link className={link} to="/terms">{t('Terms')}</Link>
        </nav>
      </div>
      <div className="border-t border-white/10 px-4 py-5 text-center text-xs text-slate-400">
        <strong className="font-semibold tracking-wide text-white">MEDICINEKHOJ — DEVELOPED BY RAFEUL</strong> · Information & personal organization only — consult a doctor or pharmacist.
      </div>
    </footer>
  );
}

function AuthButtons() {
  const { user, signOut, loading } = useAuth();
  const { t } = useLang();
  if (loading) return null;
  return user ? (
    <>
      <Link to="/app" className={`${btn.primary} hidden sm:inline-flex`}>{t('Dashboard')}</Link>
      <button className={`${btn.secondary} hidden sm:inline-flex`} onClick={signOut}>{t('Sign out')}</button>
    </>
  ) : (
    <>
      <Link to="/auth" className={`${btn.secondary} hidden sm:inline-flex`}>{t('Sign in')}</Link>
      <Link to="/app" className={`${btn.primary} hidden sm:inline-flex`}>{t('Get Started')}</Link>
    </>
  );
}

export function PublicLayout() {
  const { t } = useLang();
  const loc = useLocation();
  useDocumentMeta(loc.pathname);
  const [open, setOpen] = useState(false);
  const nl = 'rounded-xl px-3.5 py-2 text-sm font-medium text-navy-700 transition hover:bg-mint-50 hover:text-emerald-800 aria-[current=page]:bg-emerald-50 aria-[current=page]:font-semibold aria-[current=page]:text-emerald-900';

  return (
    <div className="flex min-h-screen flex-col bg-[#fafbf9]">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <Logo />
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
            <NavLink to="/" end className={nl}>{t('Home')}</NavLink>
            <NavLink to="/app/guide" className={nl}>{t('Medicines')}</NavLink>
            <NavLink to="/app/lens" className={nl}>MediLens</NavLink>
            <NavLink to="/app/find" className={nl}>MediFind</NavLink>
            <NavLink to="/about" className={nl}>{t('About')}</NavLink>
          </nav>
          <div className="flex items-center gap-2">
            <LangToggle />
            <AuthButtons />
            <button
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white text-navy-800 lg:hidden"
              aria-label="Menu"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <Icon name={open ? 'x' : 'menu'} />
            </button>
          </div>
        </div>
        {open && (
          <nav className="grid gap-1 border-t border-slate-200 bg-white px-4 py-3 shadow-lg lg:hidden animate-fade" aria-label="Mobile" onClick={() => setOpen(false)}>
            <NavLink to="/" end className={nl}>{t('Home')}</NavLink>
            <NavLink to="/app/guide" className={nl}>{t('Medicines')}</NavLink>
            <NavLink to="/app/lens" className={nl}>MediLens</NavLink>
            <NavLink to="/app/find" className={nl}>MediFind</NavLink>
            <NavLink to="/about" className={nl}>{t('About')}</NavLink>
            <NavLink to="/faq" className={nl}>FAQ</NavLink>
            <NavLink to="/contact" className={nl}>{t('Contact')}</NavLink>
            <NavLink to="/app" className={nl}>{t('Get Started')}</NavLink>
            <NavLink to="/auth" className={nl}>{t('Sign in')}</NavLink>
          </nav>
        )}
      </header>
      <main key={loc.pathname} className="flex-1 animate-fade"><Outlet /></main>
      <Footer />
    </div>
  );
}

export function AppShell() {
  const { t } = useLang();
  const { user, profile, configured, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useDocumentMeta(loc.pathname);

  const topPill =
    'inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[13px] font-medium text-navy-600 transition hover:bg-slate-100 hover:text-navy-900 aria-[current=page]:bg-emerald-50 aria-[current=page]:font-semibold aria-[current=page]:text-emerald-900 aria-[current=page]:ring-1 aria-[current=page]:ring-emerald-200';
  const drawerItem =
    'flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2 text-sm font-medium text-navy-700 transition hover:bg-mint-50 hover:text-emerald-900 aria-[current=page]:bg-emerald-50 aria-[current=page]:font-semibold aria-[current=page]:text-emerald-900 aria-[current=page]:ring-1 aria-[current=page]:ring-emerald-200';
  const bottomNavCls =
    'flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold text-navy-500 transition hover:text-emerald-800 aria-[current=page]:text-emerald-800';

  const moduleLinks = (cls: string) => (
    <>
      <NavLink to="/app" end className={cls}><Icon name="home" className="h-4 w-4 shrink-0" /><span>{t('Dashboard')}</span></NavLink>
      {MODULES.map((m) => (
        <NavLink key={m.key} to={m.path} className={cls}>
          <Icon name={m.icon} className="h-4 w-4 shrink-0" />
          <span>{m.title}</span>
        </NavLink>
      ))}
      {(profile?.role === 'pharmacy' || profile?.role === 'admin') && (
        <NavLink to="/app/pharmacy" className={cls}><Icon name="store" className="h-4 w-4 shrink-0" /><span>{t('Pharmacy')}</span></NavLink>
      )}
      {profile?.role === 'admin' && (
        <NavLink to="/app/admin" className={cls}><Icon name="shield" className="h-4 w-4 shrink-0" /><span>{t('Admin')}</span></NavLink>
      )}
    </>
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#fafbf9]">
      {/* Tier 1: Luminous healthcare top bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white text-navy-800 lg:hidden"
              aria-label="Menu"
              aria-expanded={open}
              onClick={() => setOpen(true)}
            >
              <Icon name="menu" />
            </button>
            <Logo />
            <Link to="/" className="hidden rounded-lg px-2.5 py-1 text-xs font-medium text-navy-500 transition hover:bg-slate-100 hover:text-navy-900 md:inline-flex">
              {t('Home')}
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <LangToggle />
            {user ? (
              <div className="hidden items-center gap-2 sm:flex">
                <span className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-surface-warm px-3 text-xs font-medium text-navy-700">
                  <span className="max-w-[140px] truncate font-semibold text-navy-900">{profile?.full_name || user.email}</span>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 capitalize text-emerald-800 ring-1 ring-emerald-200">
                    {profile?.role ?? 'user'}
                  </span>
                </span>
                <button onClick={signOut} className={btn.secondary}>{t('Sign out')}</button>
              </div>
            ) : (
              <Link to="/auth" className={`${btn.primary} hidden sm:inline-flex`}>{t('Sign in')}</Link>
            )}
          </div>
        </div>

        {/* Tier 2: Desktop calm pill navigation (replaces POS dark left sidebar) */}
        <div className="hidden border-t border-slate-100 bg-white/95 lg:block">
          <nav
            className="mx-auto flex max-w-7xl flex-wrap items-center gap-1 px-6 py-2"
            aria-label="App"
          >
            {moduleLinks(topPill)}
          </nav>
        </div>
      </header>

      {/* Mobile Drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden animate-fade">
          <div className="absolute inset-0 bg-navy-950/40 backdrop-blur-xs" onClick={() => setOpen(false)} />
          <div className="relative flex h-full w-[290px] max-w-[85vw] flex-col gap-4 border-r border-slate-200 bg-white p-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <Logo />
              <button className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 text-navy-700" aria-label="Close" onClick={() => setOpen(false)}>
                <Icon name="x" className="mx-auto h-5 w-5" />
              </button>
            </div>
            <nav className="grid flex-1 content-start gap-1 overflow-y-auto" aria-label="Mobile workspace" onClick={() => setOpen(false)}>
              {moduleLinks(drawerItem)}
            </nav>
            <div className="border-t border-slate-100 pt-3">
              {user ? (
                <div className="space-y-2 rounded-2xl bg-slate-50 p-3 text-xs text-navy-700">
                  <p className="truncate font-semibold text-navy-900">{profile?.full_name || user.email}</p>
                  <p className="capitalize text-emerald-800">{profile?.role ?? 'user'}</p>
                  <button onClick={signOut} className={`${btn.secondary} w-full`}>{t('Sign out')}</button>
                </div>
              ) : (
                <Link to="/auth" className={`${btn.primary} w-full`} onClick={() => setOpen(false)}>{t('Sign in')}</Link>
              )}
            </div>
          </div>
        </div>
      )}

      <main key={loc.pathname} className="mx-auto w-full max-w-7xl min-w-0 flex-1 px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:pb-10 animate-fade">
        {!configured && (
          <div className="mb-5">
            <ErrorBox message="Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local." />
          </div>
        )}
        <Outlet />
      </main>

      <Footer />

      {/* Mobile sticky bottom navigation */}
      <nav aria-label="Mobile quick navigation" className="fixed inset-x-0 bottom-0 z-30 flex items-center border-t border-slate-200 bg-white/95 px-1 backdrop-blur-md lg:hidden">
        <NavLink to="/app" end className={bottomNavCls}><Icon name="home" className="h-5 w-5" /><span>{t('Home')}</span></NavLink>
        <NavLink to="/app/lens" className={bottomNavCls}><Icon name="camera" className="h-5 w-5" /><span>MediLens</span></NavLink>
        <NavLink to="/app/find" className={bottomNavCls}><Icon name="pin" className="h-5 w-5" /><span>MediFind</span></NavLink>
        <NavLink to="/app/guide" className={bottomNavCls}><Icon name="book" className="h-5 w-5" /><span>MediGuide</span></NavLink>
        <button type="button" onClick={() => setOpen(true)} className={bottomNavCls} aria-label="More modules">
          <Icon name="menu" className="h-5 w-5" /><span>More</span>
        </button>
      </nav>
    </div>
  );
}
