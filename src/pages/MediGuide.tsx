import { Link, useSearchParams } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { guideVerificationMeta, resolveClinicalGuide } from '@/lib/guide';
import { db } from '@/lib/db';
import { searchMedicinesDetailed, medicineLabel, type Guide, type Medicine } from '@/lib/medicines';
import type { RankedMedicine } from '@/lib/search';
import { useLang } from '@/lib/i18n';
import { Card, EmptyState, ErrorBox, Icon, PageHeader, Pill, Spinner, VerifyBadge, btn, inputCls } from '@/components/ui';

const FORMS = ['Tablet', 'Capsule', 'Suspension', 'Syrup', 'Oral Powder', 'Injection'];
const EXAMPLES = ['Napa', 'Paracetamol', 'Omeprazole 20 mg', 'Square', 'নাপা', 'প্যারাসিটামল'];

export default function MediGuide() {
  const { t } = useLang();
  const [params, setParams] = useSearchParams();
  const term = params.get('q') ?? '';
  const formFilter = params.get('form') ?? '';
  const verFilter = (params.get('ver') ?? '') as '' | 'verified' | 'source_listed' | 'unverified';
  const [q, setQ] = useState(term);
  const [state, setState] = useState<{
    loading: boolean;
    error: string;
    rows: RankedMedicine[];
    guidesByMed: Map<string, Guide>;
    allMedicines: Medicine[];
    allGuides: Guide[];
  }>({
    loading: true,
    error: '',
    rows: [],
    guidesByMed: new Map(),
    allMedicines: [],
    allGuides: [],
  });

  useEffect(() => {
    setQ(term);
  }, [term]);

  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: '' }));
    Promise.all([
      searchMedicinesDetailed(term, 48, { dosageForm: formFilter || undefined, verification: verFilter || undefined }),
      db.all<Guide>('medicine_guides').catch(() => [] as Guide[]),
      db.list<Medicine>('medicines', { limit: 500 }).catch(() => [] as Medicine[]),
    ])
      .then(([rows, guides, allMeds]) => {
        if (!live) return;
        setState({
          loading: false,
          error: '',
          rows,
          guidesByMed: new Map(guides.map((g) => [g.medicine_id, g])),
          allMedicines: allMeds.length ? allMeds : rows.map((r) => r.medicine),
          allGuides: guides,
        });
      })
      .catch((e) =>
        live &&
        setState({
          loading: false,
          error: e.message,
          rows: [],
          guidesByMed: new Map(),
          allMedicines: [],
          allGuides: [],
        }),
      );
    return () => {
      live = false;
    };
  }, [term, formFilter, verFilter]);

  const updateParams = (nextQ: string, nextForm = formFilter, nextVer: string = verFilter) => {
    const p: Record<string, string> = {};
    if (nextQ.trim()) p.q = nextQ.trim();
    if (nextForm) p.form = nextForm;
    if (nextVer) p.ver = nextVer;
    setParams(p);
  };

  return (
    <>
      <PageHeader
        icon="book"
        title="MediGuide"
        subtitle="Search by brand, generic, strength, manufacturer, or বাংলা name — every entry displays its source and verification level."
      />

      <Card className="mb-5">
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            updateParams(q);
          }}
          role="search"
        >
          <div className="relative flex-1">
            <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-navy-500" />
            <input
              className={`${inputCls} pl-11`}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Brand, generic, strength (500 mg), manufacturer, or বাংলা…"
              aria-label={t('Find a medicine')}
            />
          </div>
          <button className={btn.primary} type="submit">
            <Icon name="search" />
            {t('Search')}
          </button>
        </form>

        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto]">
          <select
            aria-label="Filter by dosage form"
            className={inputCls}
            value={formFilter}
            onChange={(e) => updateParams(q, e.target.value, verFilter)}
          >
            <option value="">All dosage forms</option>
            {FORMS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by verification status"
            className={inputCls}
            value={verFilter}
            onChange={(e) => updateParams(q, formFilter, e.target.value)}
          >
            <option value="">All verification levels</option>
            <option value="verified">Verified (admin/source reviewed)</option>
            <option value="source_listed">Source-listed (registry import)</option>
            <option value="unverified">Unverified</option>
          </select>

          {(term || formFilter || verFilter) && (
            <button
              type="button"
              className={btn.secondary}
              onClick={() => {
                setQ('');
                setParams({});
              }}
            >
              Clear
            </button>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-navy-500">Try:</span>
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setQ(ex);
                updateParams(ex);
              }}
              className="min-h-[44px] rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-emerald-900 shadow-sm transition hover:border-emerald-300 hover:bg-mint-50"
            >
              {ex}
            </button>
          ))}
        </div>
      </Card>

      {state.loading && <Spinner />}
      {state.error && <ErrorBox message={state.error} />}
      {!state.loading && !state.error && state.rows.length === 0 && (
        <EmptyState
          title={t('No results')}
          text={
            term
              ? `No medicine in the current catalogue matched "${term}". Try a generic name, shorter spelling, or clear active filters.`
              : 'No medicines have been loaded into the catalogue yet. Administrators can apply migration 0005 or import an authorized CSV.'
          }
        />
      )}

      {!state.loading && !state.error && state.rows.length > 0 && (
        <>
          <p className="mb-3 text-xs font-medium text-navy-500">
            Showing {state.rows.length} {state.rows.length === 1 ? 'medicine' : 'medicines'}
            {term ? ` for "${term}"` : ' in catalogue'}
          </p>
          <ul className="grid gap-3 md:grid-cols-2">
            {state.rows.map(({ medicine: m, matchedFields }) => {
              const resolved = resolveClinicalGuide(m, state.allMedicines, state.allGuides);
              const guideMeta = guideVerificationMeta(resolved.guide);
              return (
                <li key={m.id}>
                  <Link to={`/app/guide/${m.id}`} className="block h-full">
                    <Card className="flex h-full flex-col justify-between transition duration-150 hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-soft">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h2 className="min-w-0 break-words font-display text-lg font-semibold text-navy-900">
                            {medicineLabel(m)}
                            {m.brand_name_bn && <span className="ml-1.5 font-sans text-sm font-normal text-navy-500">({m.brand_name_bn})</span>}
                          </h2>
                          <VerifyBadge status={m.verification} />
                        </div>
                        <p className="mt-1 break-words text-sm font-medium text-emerald-900">
                          {m.generic_name}
                          {m.generic_name_bn && <span className="ml-1 text-navy-500">· {m.generic_name_bn}</span>}
                        </p>
                        <p className="mt-0.5 text-sm text-navy-500">{m.manufacturer || 'Manufacturer not recorded'}</p>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <Pill tone={guideMeta.state === 'missing' ? 'amber' : guideMeta.tone}>
                          {guideMeta.state === 'missing'
                            ? 'Registration only · No monograph'
                            : resolved.origin === 'direct_db'
                              ? `Clinical guide · ${guideMeta.label}`
                              : `Generic guide · ${guideMeta.label}`}
                        </Pill>
                        {matchedFields.includes('fuzzy') && <Pill tone="amber">Closest spelling match</Pill>}
                        {matchedFields.includes('bangla') && <Pill>বাংলা match</Pill>}
                        {matchedFields.includes('strength') && <Pill>{m.strength}</Pill>}
                        {matchedFields.includes('manufacturer') && <Pill>Manufacturer match</Pill>}
                      </div>
                    </Card>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}
