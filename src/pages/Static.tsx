import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Card, Icon, Notice, Pill } from '@/components/ui';
import { MODULES } from '@/lib/modules';

function Doc({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14 animate-rise">
      <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">MedicineKhoj · Developed by Rafeul</p>
      <h1 className="mt-1 font-display text-3xl font-semibold text-navy-900 sm:text-4xl">{title}</h1>
      {subtitle && <p className="mt-2 text-base text-navy-500">{subtitle}</p>}
      <div className="mt-6 grid gap-4 text-[15px] leading-relaxed text-navy-700 [&_h2]:mt-5 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-navy-900 [&_ul]:list-disc [&_ul]:pl-5">
        {children}
      </div>
    </div>
  );
}

export const About = () => (
  <Doc
    title="About MedicineKhoj"
    subtitle="Find Medicines. Understand Medicines. Manage Medicines."
  >
    <p>
      MedicineKhoj is a healthcare information and personal medicine management platform built for Bangladesh. It brings together package scanning, pharmacy discovery, source-backed clinical monographs, digital prescription storage, dose reminders, expiry tracking, English-to-Bangla leaflet translation, drug interaction safety checking, and side-by-side product comparison in one calm bilingual interface.
    </p>

    <h2>Nine Integrated Modules</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      {MODULES.map((m) => (
        <Link
          key={m.key}
          to={m.path}
          className="rounded-xl border border-mint-200 bg-white p-3.5 shadow-card transition hover:border-emerald-600"
        >
          <p className="font-display font-semibold text-navy-900">{m.title}</p>
          <p className="mt-0.5 text-xs text-navy-500">{m.desc}</p>
        </Link>
      ))}
    </div>

    <h2>Core Principles</h2>
    <ul>
      <li>Medicine records must always preserve source attribution, retrieval context, and verification status.</li>
      <li>Source-listed data must never be misrepresented as pharmacist-reviewed unless an authorized reviewer has signed off with a review date.</li>
      <li>Personal prescriptions, inventory photos, leaflet translations, safety checks, and comparisons belong strictly to the user via PostgreSQL Row Level Security and private storage folders.</li>
    </ul>

    <h2>Strict Medical Safety Boundaries</h2>
    <p>
      MedicineKhoj is strictly an informational and personal organization tool — not a clinic, pharmacy, or prescriber. Symptom checkers, disease diagnosis, temporary medicine suggestions, AI-generated prescriptions, and independent dosage recommendations are permanently excluded by design.
    </p>

    <Card className="mt-2 border-emerald-700/20 bg-emerald-900 text-white">
      <p className="text-xs font-semibold uppercase tracking-wider text-mint-200">Product Credits</p>
      <h2 className="!mt-1 font-display text-2xl font-semibold text-white">DEVELOPED BY RAFEUL</h2>
      <p className="mt-2 text-sm text-mint-100/90">
        Product concept, architecture, engineering, database security design, and bilingual UX led and developed by <strong>Rafeul</strong>.
      </p>
    </Card>
  </Doc>
);

const FAQS: readonly { q: string; a: string }[] = [
  {
    q: 'What does "Source-listed" vs "Verified" / "Pharmacist-reviewed" mean?',
    a: 'Source-listed records come directly from named official registries or public clinical references (such as DGDA, WHO EML, or NLM MedlinePlus) and have not yet received individual pharmacist sign-off. A record is labeled Pharmacist-reviewed or Verified only when an authorized administrator links a cited source and records a review date.',
  },
  {
    q: 'Does MediFind verify every pharmacy on the map?',
    a: 'No. MediFind clearly separates MedicineKhoj-verified registered pharmacies (submitted with address/license evidence and approved by an admin) from community-mapped pharmacies fetched live via OpenStreetMap / Overpass API.',
  },
  {
    q: 'How are my prescriptions, cabinet photos, and leaflet translations protected?',
    a: 'Every personal database table enforces PostgreSQL Row Level Security scoped to your authenticated user ID (auth.uid()), and all uploaded files reside inside private Supabase Storage buckets under per-user folder isolation with short-lived signed URLs.',
  },
  {
    q: 'Does "no interaction found" in MediSafe mean two medicines are safe together?',
    a: 'No. The interaction dataset is incomplete and only reports pairs backed by cited reference sources. Never assume safety from brand or generic name similarity, and always consult a licensed doctor or pharmacist before starting, stopping, or combining medicines.',
  },
  {
    q: 'If two products share a generic name in MediCompare, are they automatically interchangeable?',
    a: 'No. Differences in strength, dosage form, release mechanism (such as immediate-release vs extended-release), or excipients can affect safety and absorption. Always consult a pharmacist or physician before substituting products.',
  },
  {
    q: 'Why can reminders not guarantee delivery if my browser or phone is completely closed?',
    a: 'Client-side browser and PWA notifications rely on the browser or installed web app staying active or permitted by the operating system. Always keep reliable alarms or physical cues for time-critical medication schedules.',
  },
  {
    q: 'How can a pharmacy owner list their pharmacy on MedicineKhoj?',
    a: 'Sign up with the Pharmacy owner account role, submit your pharmacy address, GPS coordinates, opening hours, and DGDA/trade license reference inside the Pharmacy Dashboard, and await administrator approval.',
  },
];

export const FAQ = () => {
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  return (
    <Doc
      title="Frequently Asked Questions"
      subtitle="Clear answers about data provenance, privacy, verification labels, and module capabilities."
    >
      <div className="grid gap-3">
        {FAQS.map((item, idx) => {
          const isOpen = openIdx === idx;
          return (
            <Card key={item.q} className="p-0 overflow-hidden">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenIdx(isOpen ? null : idx)}
                className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left font-semibold text-navy-900 hover:bg-mint-50"
              >
                <span>{item.q}</span>
                <Icon name={isOpen ? 'x' : 'plus'} className="h-4 w-4 shrink-0 text-emerald-700" />
              </button>
              {isOpen && <div className="border-t border-mint-100 px-4 py-3 text-sm text-navy-700">{item.a}</div>}
            </Card>
          );
        })}
      </div>
      <Notice tone="info">
        Need help or want to report a data correction? Visit the <Link className="font-semibold underline" to="/contact">Contact & Support</Link> page.
      </Notice>
    </Doc>
  );
};

export const Contact = () => {
  const email = import.meta.env.VITE_CONTACT_EMAIL as string | undefined;
  return (
    <Doc title="Contact & Support" subtitle="Reach MedicineKhoj (Developed by Rafeul) for data corrections, pharmacy onboarding, or technical support.">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-display text-lg font-semibold text-navy-900">Support Channel</p>
          <Pill tone={email ? 'green' : 'amber'}>{email ? 'Configured' : 'Pending launch config'}</Pill>
        </div>
        <div className="mt-2 text-sm text-navy-700">
          {email ? (
            <p>
              Email us at{' '}
              <a className="font-semibold text-emerald-800 underline" href={`mailto:${email}`}>
                {email}
              </a>
              .
            </p>
          ) : (
            <p>
              A public support email is pending configuration via <code>VITE_CONTACT_EMAIL</code> before public announcement (see <code>DEPLOYMENT_GUIDE.md</code>).
            </p>
          )}
        </div>
      </Card>

      <h2>Support Guidelines</h2>
      <ul>
        <li><strong>Report clinical or pricing discrepancies:</strong> Include the medicine brand name, strength, page link, and the authoritative DGDA or manufacturer package reference.</li>
        <li><strong>Pharmacy listing requests:</strong> Create a Pharmacy owner account via <Link className="underline" to="/auth">Sign up</Link> and submit your pharmacy details, coordinates, hours, and license reference for admin approval.</li>
        <li><strong>Privacy & account data:</strong> Authenticated users can delete individual prescriptions, cabinet items, reminder schedules, leaflet translations, safety checks, and comparisons directly inside each module.</li>
      </ul>

      <Notice tone="warn">
        <strong>Medical emergencies:</strong> For urgent medical issues contact a licensed physician or call Bangladesh national emergency services at <strong>999</strong>. Never rely on this website for emergency care.
      </Notice>
    </Doc>
  );
};

export const Privacy = () => (
  <Doc title="Privacy Policy" subtitle="Effective draft prepared for public launch review.">
    <p className="text-sm text-navy-500">Have a qualified Bangladesh legal advisor review prior to commercial launch.</p>
    <h2>What We Store</h2>
    <ul>
      <li>Account identity (name, email, role) managed via Supabase Authentication.</li>
      <li>User-managed records created inside your private account: prescriptions and uploaded documents, reminder schedules and dose logs, medicine expiry cabinet entries and photos, leaflet translations, saved MediSafe checks, and saved MediCompare tables.</li>
      <li>Pharmacy listings and stock details explicitly submitted by registered pharmacy owners for public directory approval.</li>
    </ul>
    <h2>How Personal Records Are Protected</h2>
    <ul>
      <li>Every personal table enforces PostgreSQL Row Level Security (`user_id = auth.uid()`).</li>
      <li>Uploaded prescription files (`prescriptions`), package photos (`medicine_photos`), and leaflets (`leaflet_documents`) are stored in private Supabase Storage buckets under owner-only folder isolation and accessed strictly via short-lived signed URLs.</li>
      <li>Image OCR runs locally in your browser via Tesseract.js before optional upload.</li>
      <li>Audit logs record identifiers and action timestamps for sensitive operations without duplicating clinical narrative content.</li>
    </ul>
    <h2>Location & External Services</h2>
    <p>Browser geolocation is used client-side in MediFind to center nearby pharmacy discovery and is not persisted on MedicineKhoj servers. Community pharmacy discovery queries OpenStreetMap Overpass API.</p>
    <h2>Translation Data Handling</h2>
    <p>Text submitted to MediTranslate is routed through the administrator-configured translation provider (self-hosted BanglaT5/NLLB/LibreTranslate when configured, or MyMemory fallback when enabled). Do not submit personal names, phone numbers, or national ID details into external translation engines.</p>
    <h2>Your Controls</h2>
    <p>You can edit, archive, or delete your personal records inside each module at any time.</p>
  </Doc>
);

export const Terms = () => (
  <Doc title="Terms of Use" subtitle="Conditions for using MedicineKhoj.">
    <p className="text-sm text-navy-500">Draft for controlled public launch — review with legal counsel before commercial scaling.</p>
    <ul>
      <li>MedicineKhoj (Developed by Rafeul) is an educational medicine reference and personal organization platform. It does not provide medical advice, diagnosis, or prescriptions.</li>
      <li>Pharmacy stock status, opening hours, and prices are supplied by pharmacy owners or community map sources and may change without notice; confirm directly with the pharmacy.</li>
      <li>OCR extraction and machine-generated Bangla translations are automated aids that can contain inaccuracies. Always verify against the original printed package, prescription, or leaflet.</li>
      <li>You must not upload unlawful content or medical documents you are not authorized to manage.</li>
      <li>Submitted pharmacy listings undergo administrator verification review and may be suspended or removed if inaccurate.</li>
    </ul>
  </Doc>
);

export const Disclaimer = () => (
  <Doc title="Medical Disclaimer" subtitle="Important clinical safety boundaries for every user.">
    <Card className="border-amber-300 bg-amber-50">
      <p className="font-semibold text-amber-950">MedicineKhoj does not diagnose, prescribe, suggest medicines for symptoms, or recommend treatment.</p>
    </Card>
    <ul>
      <li>Information is provided strictly for general reference and personal organization. It never replaces qualified medical advice from a registered physician or pharmacist.</li>
      <li>Never start, stop, or alter any dose based solely on catalogue entries, OCR results, reminders, translations, or interaction checks.</li>
      <li>Products sharing a generic name are not automatically interchangeable due to strength, release mechanism, and excipient differences. Ask a licensed pharmacist.</li>
      <li>“Pharmacist-reviewed” / “Verified” indicates an authorized reviewer recorded verification against a cited source. “Source-listed” and “Unverified” entries are shown with provenance labels without clinical sign-off.</li>
      <li>An interaction check returning zero results reflects incomplete reference coverage — never treat it as proof that a combination is safe.</li>
      <li>In any medical emergency, call <strong>999</strong> or visit the nearest hospital immediately.</li>
    </ul>
  </Doc>
);
