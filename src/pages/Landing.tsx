import { Link, useNavigate } from 'react-router-dom';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLang } from '@/lib/i18n';
import { Icon, btn } from '@/components/ui';

function Reveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(() => {
    if (typeof window === 'undefined') return true;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
    return typeof IntersectionObserver === 'undefined';
  });

  useEffect(() => {
    if (shown) return;
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold: 0.08 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shown]);

  return (
    <div
      ref={ref}
      className={`transition-all duration-500 ${shown ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'} ${className}`}
    >
      {children}
    </div>
  );
}

function HeroVisual() {
  return (
    <div className="relative mx-auto w-full max-w-lg animate-rise" aria-label="MedicineKhoj healthcare platform preview">
      {/* Main editorial clinical profile frame */}
      <div className="relative rounded-3xl border border-slate-200/90 bg-white p-5 shadow-elevated sm:p-6">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200">
              <Icon name="book" className="h-5 w-5" />
            </span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">MediGuide Reference</p>
              <p className="font-display text-lg font-semibold text-navy-900">Source-Attributed Profiles</p>
            </div>
          </div>
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
            EN · বাংলা
          </span>
        </div>

        {/* Stylized scanner + monograph visual */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="relative overflow-hidden rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-950 to-emerald-800 p-4 text-white">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-mint-200">MediLens OCR</p>
            <p className="mt-1 font-display text-base font-semibold">Package Identification</p>
            <div className="relative mt-3 h-20 rounded-xl border border-white/15 bg-white/10 p-2.5">
              <div className="h-2.5 w-24 rounded-full bg-white/75" />
              <div className="mt-2 h-2 w-16 rounded-full bg-mint-200/70" />
              <div className="mt-3 flex gap-1.5">
                <span className="h-4 w-10 rounded-full bg-emerald-500/70" />
                <span className="h-4 w-12 rounded-full bg-white/25" />
              </div>
              <div className="mk-scanline absolute inset-x-1 top-1 rounded-full" aria-hidden="true" />
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-surface-warm p-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">Clinical Clarity</p>
              <p className="mt-1 font-display text-base font-semibold text-navy-900">Ingredients &amp; Safety</p>
            </div>
            <div className="mt-3 space-y-2 text-xs text-navy-700">
              <div className="flex items-center justify-between rounded-xl bg-white px-3 py-2 shadow-sm ring-1 ring-slate-100">
                <span>Active ingredients</span>
                <Icon name="check" className="h-4 w-4 text-emerald-700" />
              </div>
              <div className="flex items-center justify-between rounded-xl bg-white px-3 py-2 shadow-sm ring-1 ring-slate-100">
                <span>Source citation</span>
                <Icon name="file" className="h-4 w-4 text-emerald-700" />
              </div>
            </div>
          </div>
        </div>

        {/* Bottom calm trust bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-mint-50 px-4 py-3 text-xs text-navy-700 ring-1 ring-emerald-200/70">
          <span className="flex items-center gap-2 font-semibold text-emerald-900">
            <Icon name="shield" className="h-4 w-4 text-emerald-700" />
            Private RLS Health Records
          </span>
          <span className="text-navy-500">64 BD Localities · OpenStreetMap</span>
        </div>
      </div>
    </div>
  );
}

const FEATURE_GROUPS = [
  {
    eyebrow: 'Discover & Identify',
    title: 'Find medicines and verified information quickly',
    desc: 'Scan packages, search bilingual monographs, and locate pharmacies near you.',
    items: [
      {
        title: 'MediLens',
        subtitle: 'Scan and identify medicine packaging.',
        path: '/app/lens',
        icon: 'camera',
        detail: 'Upload or capture a photo for client-side English & Bangla OCR with strength extraction and manual correction.',
      },
      {
        title: 'MediFind',
        subtitle: 'Discover nearby pharmacies.',
        path: '/app/find',
        icon: 'pin',
        detail: 'Filter across 64 Bangladesh localities, view interactive Leaflet maps, and open live directions.',
      },
      {
        title: 'MediGuide',
        subtitle: 'Understand medicine information.',
        path: '/app/guide',
        icon: 'book',
        detail: 'Read uses, side effects, precautions, pregnancy guidance, and cited sources with clear review badges.',
      },
    ],
  },
  {
    eyebrow: 'Personal Medicine Organization',
    title: 'Private tools for everyday medicine care',
    desc: 'Stored inside your private Row-Level Security protected account — visible only to you.',
    items: [
      {
        title: 'MediScript',
        subtitle: 'Manage digital prescriptions.',
        path: '/app/script',
        icon: 'file',
        detail: 'Store prescription images or PDFs privately with editable OCR draft review and user confirmation.',
      },
      {
        title: 'MediReminder',
        subtitle: 'Manage medicine schedules.',
        path: '/app/reminders',
        icon: 'bell',
        detail: 'Confirm your own daily or weekday schedules, track doses taken/skipped/missed, and follow refill alerts.',
      },
      {
        title: 'MediExpiry',
        subtitle: 'Track medicine expiry dates.',
        path: '/app/expiry',
        icon: 'box',
        detail: 'Organize home medicine cabinets by calendar expiry date, batch number, storage place, and quantity.',
      },
    ],
  },
  {
    eyebrow: 'Language, Safety & Comparison',
    title: 'Clear bilingual understanding and side-by-side context',
    desc: 'Transparent clinical caution with honest limits — never guesses or diagnoses.',
    items: [
      {
        title: 'MediTranslate',
        subtitle: 'Understand medicine leaflets in Bangla.',
        path: '/app/translate',
        icon: 'lang',
        detail: 'Extract leaflet images or multi-page PDFs and view structured English-to-Bangla translations side by side.',
      },
      {
        title: 'MediSafe',
        subtitle: 'Explore known medicine interaction information.',
        path: '/app/safe',
        icon: 'shield',
        detail: 'Spot duplicate active ingredients and inspect source-backed interaction evidence with incomplete-data notices.',
      },
      {
        title: 'MediCompare',
        subtitle: 'Compare medicine information.',
        path: '/app/compare',
        icon: 'scale',
        detail: 'Compare 2 to 6 products across 14 formulation, clinical, pricing, and source rows on desktop or mobile.',
      },
    ],
  },
] as const;

export default function Landing() {
  const { t } = useLang();
  const nav = useNavigate();
  const [q, setQ] = useState('');

  const go = (e: React.FormEvent) => {
    e.preventDefault();
    nav(`/app/guide?q=${encodeURIComponent(q)}`);
  };

  return (
    <>
      {/* Editorial Healthcare Hero */}
      <section className="mk-hero-mesh border-b border-slate-200/80">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-14 sm:px-6 md:py-20 lg:grid-cols-[1.1fr_0.95fr]">
          <div className="animate-rise">
            <div className="mb-4 inline-flex flex-wrap items-center gap-2 rounded-full border border-emerald-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-emerald-900 shadow-sm">
              <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
              <span>MEDICINEKHOJ</span>
              <span aria-hidden="true" className="text-slate-300">|</span>
              <span className="text-navy-600">{t('Find Medicines. Understand Medicines. Manage Medicines.')}</span>
            </div>

            <h1 className="font-display text-4xl font-semibold leading-[1.08] tracking-tight text-navy-900 sm:text-5xl lg:text-[3.4rem]">
              {t('Understand Your Medicines. Take Control of Your Health.')}
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-navy-600 sm:text-lg">
              Discover medicine information, scan medicine packaging, find nearby pharmacies and manage your personal medicine records in one place.
            </p>

            {/* Floating Search Bar */}
            <form
              onSubmit={go}
              role="search"
              className="mt-7 flex max-w-xl flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-soft sm:flex-row sm:items-center"
            >
              <div className="relative flex-1">
                <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-navy-500" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  className="min-h-[46px] w-full rounded-xl bg-transparent pl-11 pr-3 text-sm text-navy-900 placeholder:text-navy-500/70 focus:outline-none"
                  placeholder={t('Search by brand or generic name')}
                  aria-label={t('Find a medicine')}
                />
              </div>
              <button className={btn.primary} type="submit">
                {t('Search')}
              </button>
            </form>

            {/* Quick lookups */}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-navy-500">
              <span>Try:</span>
              {['Napa', 'Seclo', 'Amdocal', 'Zimax'].map((sample) => (
                <Link
                  key={sample}
                  to={`/app/guide?q=${encodeURIComponent(sample)}`}
                  className="rounded-full border border-slate-200 bg-white px-3 py-1 font-medium text-navy-700 transition hover:border-emerald-300 hover:bg-mint-50 hover:text-emerald-900"
                >
                  {sample}
                </Link>
              ))}
            </div>

            {/* Primary & Secondary CTAs */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link to="/app/guide" className={btn.primary}>
                <Icon name="book" className="h-4 w-4" />
                {t('Explore Medicines')}
              </Link>
              <a href="#features" className={btn.secondary}>
                {t('Discover Features')}
              </a>
            </div>
          </div>

          <HeroVisual />
        </div>
      </section>

      {/* 9-Module Feature Showcase */}
      <section id="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20" aria-labelledby="features-heading">
        <Reveal>
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Nine Integrated Capabilities</p>
            <h2 id="features-heading" className="mt-1 font-display text-3xl font-semibold text-navy-900 sm:text-4xl">
              Everything you need to understand and organize medicines
            </h2>
            <p className="mt-3 text-base text-navy-600">
              Each module is built around transparent source attribution, privacy-first storage, and clear medical safety guardrails.
            </p>
          </div>
        </Reveal>

        <div className="mt-12 space-y-12">
          {FEATURE_GROUPS.map((group) => (
            <Reveal key={group.eyebrow}>
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-slate-200/80 pb-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">{group.eyebrow}</p>
                  <h3 className="mt-0.5 font-display text-2xl font-semibold text-navy-900">{group.title}</h3>
                </div>
                <p className="max-w-md text-sm text-navy-500">{group.desc}</p>
              </div>

              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map((item) => (
                  <Link
                    key={item.title}
                    to={item.path}
                    className="group flex flex-col justify-between rounded-3xl border border-slate-200/90 bg-white p-6 shadow-card transition duration-200 hover:-translate-y-1 hover:border-emerald-300 hover:shadow-soft"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/80 transition group-hover:bg-emerald-800 group-hover:text-white">
                          <Icon name={item.icon} className="h-5 w-5" />
                        </span>
                        <span className="text-xs font-semibold text-emerald-700 opacity-80 transition group-hover:translate-x-0.5 group-hover:opacity-100">
                          Open →
                        </span>
                      </div>
                      <h4 className="mt-5 font-display text-xl font-semibold text-navy-900">{item.title}</h4>
                      <p className="mt-1 text-sm font-semibold text-emerald-800">{item.subtitle}</p>
                      <p className="mt-2 text-sm leading-relaxed text-navy-600">{item.detail}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Clinical Integrity & Developer Credits Section */}
      <section className="border-t border-slate-200/80 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <Reveal>
            <div className="grid gap-8 rounded-3xl border border-emerald-200/80 bg-gradient-to-br from-mint-50 via-white to-emerald-50/70 p-6 shadow-soft sm:p-10 lg:grid-cols-[1.3fr_0.9fr]">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Clinical Trust &amp; Architecture</p>
                <h2 className="mt-1 font-display text-3xl font-semibold text-navy-900">Honest healthcare technology by design</h2>
                <ul className="mt-5 grid gap-3 text-sm text-navy-700 sm:grid-cols-2">
                  {[
                    'Only admin-reviewed records with a cited source are marked “Verified”.',
                    'Symptom checkers, diagnoses, and automated dosages are permanently excluded.',
                    'Interaction checks only report source-backed pairs — “none found” never means “safe”.',
                    'Prescriptions, cabinet photos, and leaflets are protected in private per-user buckets.',
                  ].map((x) => (
                    <li key={x} className="flex gap-2.5 rounded-2xl bg-white/80 p-3.5 ring-1 ring-slate-200/70">
                      <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                      <span>{x}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Link to="/disclaimer" className={btn.secondary}>{t('Medical Disclaimer')}</Link>
                  <Link to="/faq" className={btn.secondary}>FAQ</Link>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-3xl bg-navy-950 p-6 text-white shadow-elevated">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-mint-300">Product Credits</p>
                  <p className="mt-2 font-display text-2xl font-semibold text-white">MEDICINEKHOJ</p>
                  <p className="mt-1 text-sm text-slate-300">{t('Find Medicines. Understand Medicines. Manage Medicines.')}</p>
                </div>
                <div className="mt-6 border-t border-white/10 pt-4">
                  <p className="text-sm font-semibold tracking-wider text-mint-200">DEVELOPED BY RAFEUL</p>
                  <p className="mt-1 text-xs text-slate-400">{t('Developed by Rafeul')}</p>
                  <Link to="/about" className="mt-4 inline-flex min-h-[40px] items-center rounded-xl bg-white/10 px-4 text-xs font-semibold text-white transition hover:bg-white/20">
                    {t('About')} &amp; Credits →
                  </Link>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
    </>
  );
}
