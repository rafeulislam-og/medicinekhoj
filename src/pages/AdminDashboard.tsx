import { useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '@/lib/db';
import { useAuth, type Role } from '@/lib/auth';
import {
  computeCoverageReport,
  coverageToCsv,
  dedupeKey,
  errorsToCsv,
  parseCsv,
  validateImport,
  type ImportResult,
} from '@/lib/csvImport';
import { guideVerificationMeta, parseWarningsBlock, serializeWarningsBlock } from '@/lib/guide';
import { normalize } from '@/lib/parse';
import { medicineLabel, type Guide, type Medicine, type Source } from '@/lib/medicines';
import MedicinePicker from '@/components/MedicinePicker';
import {
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Notice,
  PageHeader,
  Pill,
  SignInPrompt,
  Spinner,
  VerifyBadge,
  btn,
  inputCls,
  useAsync,
} from '@/components/ui';

const TABS = ['Import', 'Catalogue', 'Clinical Review', 'Coverage', 'Interactions', 'Pharmacies', 'Areas', 'Users', 'Audit'] as const;
type Tab = (typeof TABS)[number];

export default function AdminDashboard() {
  const { user, profile } = useAuth();
  const [tab, setTab] = useState<Tab>('Import');
  if (!user) return <><PageHeader icon="shield" title="Admin" subtitle="Administration." /><SignInPrompt /></>;
  if (profile?.role !== 'admin') return <><PageHeader icon="shield" title="Admin" subtitle="Administration." /><EmptyState title="Administrators only" text="Your account does not have the admin role. Roles are granted by the project owner (see DEPLOYMENT.md)." /></>;
  return (
    <>
      <PageHeader icon="shield" title="Admin dashboard" subtitle="Import and review medicine data, review clinical monographs, track coverage, approve pharmacies, and inspect audit logs." />
      <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto rounded-xl bg-mint-100 p-1">
        {TABS.map((x) => (
          <button
            key={x}
            role="tab"
            aria-selected={tab === x}
            onClick={() => setTab(x)}
            className={`min-h-[44px] shrink-0 rounded-lg px-4 text-sm font-semibold ${tab === x ? 'bg-white text-emerald-900 shadow-sm' : 'text-navy-700'}`}
          >
            {x}
          </button>
        ))}
      </div>
      {tab === 'Import' && <ImportTab />}
      {tab === 'Catalogue' && <CatalogueTab />}
      {tab === 'Clinical Review' && <ClinicalReviewTab />}
      {tab === 'Coverage' && <CoverageTab />}
      {tab === 'Interactions' && <InteractionsTab />}
      {tab === 'Pharmacies' && <PharmaciesTab />}
      {tab === 'Areas' && <AreasTab />}
      {tab === 'Users' && <UsersTab />}
      {tab === 'Audit' && <AuditTab />}
    </>
  );
}

function SourceSelect({ id, sources, value, onChange, required }: { id?: string; sources: Source[]; value: string; onChange: (v: string) => void; required?: boolean }) {
  return (
    <select id={id} required={required} className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{required ? 'Select source…' : 'No source'}</option>
      {sources.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </select>
  );
}
const useSources = () => useAsync(() => db.list<Source>('medicine_sources', { order: ['name'] }), []);

function ImportTab() {
  const { user } = useAuth();
  const sources = useSources();
  const [sid, setSid] = useState('');
  const [level, setLevel] = useState<'unverified' | 'source_listed'>('unverified');
  const [ns, setNs] = useState({ name: '', url: '', licence: '' });
  const [res, setRes] = useState<ImportResult | null>(null);
  const [fname, setFname] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const runs = useAsync(
    () =>
      db.list<{ id: string; filename: string; total_rows: number; inserted_rows: number; skipped_rows: number; created_at: string }>(
        'import_runs',
        { order: ['created_at', false], limit: 10 },
      ),
    [],
  );

  const addSource = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const [s] = await db.insert<Source>('medicine_sources', {
        name: ns.name.trim(),
        url: ns.url.trim() || null,
        licence_note: ns.licence.trim() || null,
        retrieved_at: new Date().toISOString().slice(0, 10),
      });
      setNs({ name: '', url: '', licence: '' });
      setSid(s.id);
      sources.reload();
    } catch (er) {
      setError((er as Error).message);
    }
  };

  const validateText = async (csvText: string, name: string) => {
    setError('');
    setMsg('');
    setBusy('Validating…');
    setFname(name);
    try {
      const existing = await db.all<Medicine>('medicines');
      setRes(
        validateImport(
          csvText,
          new Set(
            existing.map((m) =>
              dedupeKey({
                normalized_brand: m.normalized_brand,
                strength: m.strength,
                dosage_form: m.dosage_form ?? '',
                manufacturer: m.manufacturer ?? '',
              }),
            ),
          ),
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const preview = async (file?: File) => {
    if (!file) return;
    await validateText(await file.text(), file.name);
  };

  const loadStarterPreview = async () => {
    try {
      const r = await fetch('/templates/starter_catalogue_bd.csv');
      if (!r.ok) throw new Error('Could not fetch starter_catalogue_bd.csv');
      setLevel('source_listed');
      await validateText(await r.text(), 'starter_catalogue_bd.csv');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const commit = async () => {
    if (!res || !sid) return;
    setBusy('Importing…');
    setError('');
    try {
      const rows = res.valid.map((r) => ({ id: crypto.randomUUID(), r }));
      for (let i = 0; i < rows.length; i += 200) {
        const chunk = rows.slice(i, i + 200);
        await db.insert(
          'medicines',
          chunk.map(({ id, r }) => ({
            id,
            brand_name: r.brand_name,
            brand_name_bn: r.brand_name_bn,
            generic_name: r.generic_name,
            generic_name_bn: r.generic_name_bn,
            normalized_brand: r.normalized_brand,
            normalized_generic: r.normalized_generic,
            strength: r.strength,
            dosage_form: r.dosage_form,
            manufacturer: r.manufacturer,
            price_bdt: r.price_bdt,
            dgda_reg_no: r.dgda_reg_no,
            source_id: sid,
            source_ref: r.source_ref,
            verification: level,
          })),
        );
        await db.insert(
          'medicine_ingredients',
          chunk.flatMap(({ id, r }) => r.ingredients.map((g) => ({ medicine_id: id, ...g }))),
          { onConflict: 'medicine_id,normalized_name', ignoreDuplicates: true },
        );
      }
      const errs = [...res.errors, ...res.duplicates];
      await db.insert('import_runs', {
        admin_id: user!.id,
        source_id: sid,
        filename: fname,
        total_rows: res.total,
        inserted_rows: rows.length,
        skipped_rows: errs.length,
        errors: errs,
      });
      setMsg(`Imported ${rows.length} medicines as “${level}”. ${errs.length} rows skipped.`);
      setRes(null);
      runs.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const download = () => {
    if (!res) return;
    const blob = new Blob([errorsToCsv([...res.errors, ...res.duplicates])], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `import-errors-${Date.now()}.csv`;
    a.click();
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="grid h-fit gap-4">
        <h2 className="font-display text-xl font-semibold">1. Source</h2>
        {sources.loading ? <Spinner /> : <Field label="Data source"><SourceSelect sources={sources.data ?? []} value={sid} onChange={setSid} required /></Field>}
        <form className="grid gap-3 rounded-xl bg-mint-50 p-3" onSubmit={addSource}>
          <p className="text-sm font-semibold">Add a source</p>
          <input required className={inputCls} placeholder="Name (e.g. DGDA registered drug list, 2026)" value={ns.name} onChange={(e) => setNs({ ...ns, name: e.target.value })} />
          <input className={inputCls} placeholder="URL (e.g. https://dgda.gov.bd)" value={ns.url} onChange={(e) => setNs({ ...ns, url: e.target.value })} />
          <input className={inputCls} placeholder="Licence / terms note" value={ns.licence} onChange={(e) => setNs({ ...ns, licence: e.target.value })} />
          <button className={btn.secondary}>Add source</button>
        </form>
        <Field label="Label imported rows as" hint="“Verified” can only be set per record after review in the Catalogue tab — never bulk-applied.">
          <select className={inputCls} value={level} onChange={(e) => setLevel(e.target.value as 'unverified')}>
            <option value="unverified">Unverified</option>
            <option value="source_listed">Source-listed (copied from cited official registry)</option>
          </select>
        </Field>
      </Card>

      <Card className="grid h-fit gap-4">
        <h2 className="font-display text-xl font-semibold">2. CSV file</h2>
        <Field
          label="Medicine CSV"
          hint="Supports canonical columns (brand_name, brand_name_bn, generic_name, generic_name_bn, strength, dosage_form, manufacturer, price_bdt, dgda_reg_no, ingredients, source_ref) and DGDA headers (Trade Name, Generic Name, DAR No, Company)."
        >
          <input
            type="file"
            accept=".csv,text/csv"
            className={inputCls}
            onChange={(e) => {
              void preview(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </Field>
        <div>
          <button type="button" className={btn.secondary} onClick={loadStarterPreview}>
            Preview 16-item Bangladesh starter CSV
          </button>
        </div>
        {busy && <p role="status" className="text-sm text-navy-500">{busy}</p>}
        {error && <ErrorBox message={error} />}
        {msg && <Notice>{msg}</Notice>}
        {res && (
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-2">
              <Pill tone="green">{res.valid.length} valid</Pill>
              <Pill tone="amber">{res.duplicates.length} duplicates</Pill>
              <Pill tone="red">{res.errors.length} errors</Pill>
              <Pill>{res.total} rows</Pill>
            </div>
            {res.errors.length > 0 && (
              <ul className="max-h-40 overflow-auto rounded-xl border border-red-200 bg-red-50 p-3 text-xs">
                {res.errors.slice(0, 50).map((e, i) => (
                  <li key={i}>
                    Line {e.line} · {e.field}: {e.message}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <button className={btn.primary} disabled={!sid || !res.valid.length || !!busy} onClick={commit}>
                Import {res.valid.length} medicines
              </button>
              {res.errors.length + res.duplicates.length > 0 && (
                <button className={btn.secondary} onClick={download}>
                  Download error report
                </button>
              )}
            </div>
            {!sid && <p className="text-sm text-amber-800">Choose a source first — every import must cite one.</p>}
          </div>
        )}
        <h3 className="text-sm font-semibold text-emerald-800">Recent imports</h3>
        {!runs.data?.length ? (
          <p className="text-sm text-navy-500">None yet.</p>
        ) : (
          <ul className="grid gap-1 text-sm">
            {runs.data.map((r) => (
              <li key={r.id} className="break-words">
                {new Date(r.created_at).toLocaleString()} · {r.filename} · {r.inserted_rows}/{r.total_rows} imported, {r.skipped_rows} skipped
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

const GUIDE_FIELDS = ['uses', 'mechanism', 'benefits', 'side_effects', 'warnings', 'contraindications', 'pregnancy_info', 'storage'] as const;
function CatalogueTab() {
  const { user } = useAuth();
  const sources = useSources();
  const [queueFilter, setQueueFilter] = useState<'all' | 'unverified' | 'source_listed' | 'verified'>('source_listed');
  const queue = useAsync(
    () =>
      db.list<Medicine>('medicines', {
        eq: queueFilter === 'all' ? undefined : { verification: queueFilter },
        order: ['brand_name'],
        limit: 40,
      }),
    [queueFilter],
  );
  const [m, setM] = useState<Medicine | null>(null);
  const [g, setG] = useState<Partial<Guide>>({});
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const pick = async (med: Medicine) => {
    setM(med);
    setMsg('');
    setError('');
    setG((await db.list<Guide>('medicine_guides', { eq: { medicine_id: med.id }, limit: 1 }))[0] ?? { verification: 'unverified' });
  };

  const saveMeta = async () => {
    if (!m) return;
    try {
      await db.update('medicines', m.id, {
        brand_name_bn: m.brand_name_bn?.trim() || null,
        generic_name_bn: m.generic_name_bn?.trim() || null,
        dgda_reg_no: m.dgda_reg_no?.trim() || null,
        source_id: m.source_id || null,
        source_ref: m.source_ref?.trim() || null,
      });
      setMsg('Catalogue metadata saved.');
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const setVerif = async (v: 'unverified' | 'source_listed' | 'verified') => {
    if (!m) return;
    if (v === 'verified' && !m.source_id) return setError('Attach a source to this record before verifying.');
    try {
      await db.update('medicines', m.id, {
        verification: v,
        verified_by: v === 'verified' ? user!.id : null,
        verified_at: v === 'verified' ? new Date().toISOString() : null,
      });
      setM({ ...m, verification: v });
      setMsg('Verification updated.');
      setError('');
      queue.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const saveGuide = async () => {
    if (!m) return;
    if (g.verification === 'verified' && !g.source_id) return setError('A verified guide must cite a source.');
    try {
      const body = {
        medicine_id: m.id,
        ...Object.fromEntries(GUIDE_FIELDS.map((k) => [k, (g[k] as string)?.trim() || null])),
        source_id: g.source_id || null,
        source_ref: g.source_ref?.trim() || null,
        reviewed_at: g.reviewed_at || null,
        reviewed_by: g.reviewed_at ? user!.id : null,
        verification: g.verification ?? 'unverified',
      };
      await db.insert('medicine_guides', body, { onConflict: 'medicine_id' });
      setMsg('Clinical guide saved.');
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
      <Card className="grid h-fit gap-3">
        <MedicinePicker onSelect={pick} />
        <Field label="Review queue">
          <select className={inputCls} value={queueFilter} onChange={(e) => setQueueFilter(e.target.value as 'all')}>
            <option value="source_listed">Source-listed (needs review)</option>
            <option value="unverified">Unverified</option>
            <option value="verified">Verified</option>
            <option value="all">All records</option>
          </select>
        </Field>
        {queue.loading ? (
          <Spinner />
        ) : (
          <ul className="max-h-80 divide-y divide-mint-100 overflow-auto rounded-xl border border-mint-200">
            {(queue.data ?? []).map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => void pick(item)}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-mint-50 ${m?.id === item.id ? 'bg-mint-100 font-semibold' : ''}`}
                >
                  <span className="truncate">{medicineLabel(item)}</span>
                  <VerifyBadge status={item.verification} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {!m ? (
        <EmptyState title="Select a medicine" text="Search or pick from the review queue to verify records and edit clinical information." />
      ) : (
        <Card className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold">{medicineLabel(m)}</h2>
            <VerifyBadge status={m.verification} />
          </div>
          {error && <ErrorBox message={error} />}
          {msg && <Notice>{msg}</Notice>}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Bangla brand name (optional)">
              <input className={inputCls} value={m.brand_name_bn ?? ''} onChange={(e) => setM({ ...m, brand_name_bn: e.target.value })} />
            </Field>
            <Field label="Bangla generic name (optional)">
              <input className={inputCls} value={m.generic_name_bn ?? ''} onChange={(e) => setM({ ...m, generic_name_bn: e.target.value })} />
            </Field>
            <Field label="DGDA DAR No.">
              <input className={inputCls} value={m.dgda_reg_no ?? ''} onChange={(e) => setM({ ...m, dgda_reg_no: e.target.value })} placeholder="e.g. 123-456-078" />
            </Field>
            <Field label="Source reference / FHIR slug">
              <input className={inputCls} value={m.source_ref ?? ''} onChange={(e) => setM({ ...m, source_ref: e.target.value })} />
            </Field>
          </div>
          <Field label="Record source">
            <SourceSelect sources={sources.data ?? []} value={m.source_id ?? ''} onChange={(v) => setM({ ...m, source_id: v || null })} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button className={btn.secondary} onClick={saveMeta}>Save metadata</button>
            <button className={btn.primary} onClick={() => setVerif('verified')}>Mark verified</button>
            <button className={btn.secondary} onClick={() => setVerif('source_listed')}>Source-listed</button>
            <button className={btn.secondary} onClick={() => setVerif('unverified')}>Unverified</button>
          </div>

          <h3 className="mt-2 font-display text-lg font-semibold">Clinical guide</h3>
          <Notice tone="warn">
            Enter only facts stated by the cited source. Leave fields blank if absent. Never write dosages, and never mark “Verified” without review.
          </Notice>
          {GUIDE_FIELDS.map((k) => (
            <Field key={k} label={k.replace('_', ' ')}>
              <textarea className={inputCls} value={(g[k] as string) ?? ''} onChange={(e) => setG({ ...g, [k]: e.target.value })} />
            </Field>
          ))}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Guide source">
              <SourceSelect sources={sources.data ?? []} value={g.source_id ?? ''} onChange={(v) => setG({ ...g, source_id: v })} />
            </Field>
            <Field label="Guide reference (monograph / section)">
              <input className={inputCls} value={g.source_ref ?? ''} onChange={(e) => setG({ ...g, source_ref: e.target.value })} />
            </Field>
            <Field label="Review date">
              <input type="date" className={inputCls} value={g.reviewed_at ?? ''} onChange={(e) => setG({ ...g, reviewed_at: e.target.value })} />
            </Field>
            <Field label="Guide verification">
              <select
                className={inputCls}
                value={g.verification ?? 'unverified'}
                onChange={(e) => setG({ ...g, verification: e.target.value as 'verified' })}
              >
                <option value="unverified">Unverified</option>
                <option value="source_listed">Source-listed</option>
                <option value="verified">Verified</option>
              </select>
            </Field>
          </div>
          <button className={btn.primary} onClick={saveGuide}>Save clinical guide</button>
        </Card>
      )}
    </div>
  );
}

interface ReviewFormState {
  uses: string;
  mechanism: string;
  benefits: string;
  side_effects: string;
  seriousAdverseEffects: string;
  contraindications: string;
  precautions: string;
  pregnancy_info: string;
  storage: string;
  source_id: string;
  source_ref: string;
  reviewed_at: string;
}

const EMPTY_REVIEW_FORM: ReviewFormState = {
  uses: '',
  mechanism: '',
  benefits: '',
  side_effects: '',
  seriousAdverseEffects: '',
  contraindications: '',
  precautions: '',
  pregnancy_info: '',
  storage: '',
  source_id: '',
  source_ref: '',
  reviewed_at: '',
};

function ClinicalReviewTab() {
  const { user } = useAuth();
  const sources = useSources();
  const data = useAsync(async () => {
    const [meds, guides, profiles] = await Promise.all([
      db.all<Medicine>('medicines', { order: ['brand_name'] }),
      db.all<Guide>('medicine_guides'),
      db.list<{ id: string; full_name: string | null }>('profiles', { limit: 200 }).catch(() => []),
    ]);
    return {
      meds,
      guidesByMed: new Map(guides.map((g) => [g.medicine_id, g])),
      profilesById: new Map(profiles.map((p) => [p.id, p.full_name || p.id])),
    };
  }, []);

  const [filter, setFilter] = useState<'all' | 'source_listed' | 'pharmacist_reviewed' | 'unverified' | 'missing'>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Medicine | null>(null);
  const [form, setForm] = useState<ReviewFormState>(EMPTY_REVIEW_FORM);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  if (data.loading) return <Spinner />;
  if (data.error) return <ErrorBox message={data.error} onRetry={data.reload} />;

  const { meds, guidesByMed, profilesById } = data.data!;
  const counts = { pharmacist_reviewed: 0, source_listed: 0, unverified: 0, missing: 0 };
  for (const med of meds) {
    const meta = guideVerificationMeta(guidesByMed.get(med.id));
    counts[meta.state]++;
  }

  const qLower = search.trim().toLowerCase();
  const visibleMeds = meds.filter((med) => {
    const meta = guideVerificationMeta(guidesByMed.get(med.id));
    if (filter !== 'all' && meta.state !== filter) return false;
    if (!qLower) return true;
    return (
      med.brand_name.toLowerCase().includes(qLower) ||
      med.generic_name.toLowerCase().includes(qLower) ||
      (med.manufacturer ?? '').toLowerCase().includes(qLower)
    );
  });

  const selectMed = (med: Medicine) => {
    const g = guidesByMed.get(med.id);
    const pw = parseWarningsBlock(g?.warnings);
    setSelected(med);
    setMsg('');
    setError('');
    setForm({
      uses: g?.uses ?? '',
      mechanism: g?.mechanism ?? '',
      benefits: g?.benefits ?? '',
      side_effects: g?.side_effects ?? '',
      seriousAdverseEffects: pw.seriousAdverseEffects ?? '',
      contraindications: g?.contraindications ?? '',
      precautions: pw.precautions ?? '',
      pregnancy_info: g?.pregnancy_info ?? '',
      storage: g?.storage ?? '',
      source_id: g?.source_id ?? '',
      source_ref: g?.source_ref ?? '',
      reviewed_at: g?.reviewed_at ?? '',
    });
  };

  const submitReview = async (target: 'verified' | 'source_listed' | 'unverified') => {
    if (!selected || !user) return;
    setMsg('');
    setError('');
    const warnings = serializeWarningsBlock(form.seriousAdverseEffects, form.precautions);
    const hasContent = Boolean(
      form.uses.trim() ||
        form.mechanism.trim() ||
        form.benefits.trim() ||
        form.side_effects.trim() ||
        warnings ||
        form.contraindications.trim() ||
        form.pregnancy_info.trim() ||
        form.storage.trim(),
    );

    if (target === 'verified' && (!form.source_id || !hasContent)) {
      setError('Approving as Pharmacist-Reviewed requires an authoritative source and at least one populated clinical section.');
      return;
    }
    if (target === 'source_listed' && !form.source_id) {
      setError('Saving as Source-Listed requires selecting a cited clinical source.');
      return;
    }

    const reviewDate = target === 'verified' ? form.reviewed_at || new Date().toISOString().slice(0, 10) : null;
    try {
      await db.insert(
        'medicine_guides',
        {
          medicine_id: selected.id,
          uses: form.uses.trim() || null,
          mechanism: form.mechanism.trim() || null,
          benefits: form.benefits.trim() || null,
          side_effects: form.side_effects.trim() || null,
          warnings,
          contraindications: form.contraindications.trim() || null,
          pregnancy_info: form.pregnancy_info.trim() || null,
          storage: form.storage.trim() || null,
          source_id: form.source_id || null,
          source_ref: form.source_ref.trim() || null,
          reviewed_at: reviewDate,
          reviewed_by: target === 'verified' ? user.id : null,
          verification: target,
        },
        { onConflict: 'medicine_id' },
      );
      setForm((f) => ({ ...f, reviewed_at: reviewDate ?? '' }));
      setMsg(
        target === 'verified'
          ? `Approved as Pharmacist-Reviewed (${reviewDate}).`
          : target === 'source_listed'
            ? 'Saved as Source-Listed (not marked pharmacist-reviewed).'
            : 'Marked Unverified / Rejected for clinical review.',
      );
      data.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const activeGuide = selected ? guidesByMed.get(selected.id) ?? null : null;
  const activeMeta = guideVerificationMeta(activeGuide);

  return (
    <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
      <Card className="grid h-fit gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">Clinical review queue</h2>
          <p className="text-xs text-navy-500">Distinguishes Source-listed monographs from Pharmacist-reviewed records.</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Pill tone="green">{counts.pharmacist_reviewed} Pharmacist-reviewed</Pill>
          <Pill tone="mint">{counts.source_listed} Source-listed</Pill>
          <Pill tone="amber">{counts.unverified} Unverified</Pill>
          <Pill>{counts.missing} Missing</Pill>
        </div>
        <Field label="Filter queue">
          <select className={inputCls} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">All medicines ({meds.length})</option>
            <option value="source_listed">Source-listed — needs pharmacist review ({counts.source_listed})</option>
            <option value="unverified">Unverified / Rejected ({counts.unverified})</option>
            <option value="missing">No clinical monograph ({counts.missing})</option>
            <option value="pharmacist_reviewed">Pharmacist-reviewed ({counts.pharmacist_reviewed})</option>
          </select>
        </Field>
        <input
          className={inputCls}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by brand, generic, manufacturer…"
          aria-label="Filter clinical review queue"
        />
        <ul className="max-h-96 divide-y divide-mint-100 overflow-auto rounded-xl border border-mint-200">
          {visibleMeds.map((med) => {
            const meta = guideVerificationMeta(guidesByMed.get(med.id));
            return (
              <li key={med.id}>
                <button
                  type="button"
                  onClick={() => selectMed(med)}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-mint-50 ${
                    selected?.id === med.id ? 'bg-mint-100 font-semibold' : ''
                  }`}
                >
                  <span className="min-w-0 truncate">{medicineLabel(med)}</span>
                  <Pill tone={meta.tone}>{meta.label}</Pill>
                </button>
              </li>
            );
          })}
        </ul>
      </Card>

      {!selected ? (
        <EmptyState
          title="Select a medicine to review clinical data"
          text="Pick any medicine from the queue on the left to inspect sources, edit clinical sections, record review metadata, or approve/reject."
        />
      ) : (
        <Card className="grid gap-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-xl font-semibold">{medicineLabel(selected)}</h2>
              <p className="text-sm text-navy-500">
                {selected.generic_name} · {selected.manufacturer}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={activeMeta.tone}>{activeMeta.label}</Pill>
              <Link className={btn.secondary} to={`/app/guide/${selected.id}`}>
                Open MediGuide
              </Link>
            </div>
          </div>

          <Notice tone="warn">
            Only record clinical details explicitly supported by the cited source. Leave absent fields blank — never invent uses, contraindications, dosages, or prescriptions.
          </Notice>

          {activeGuide?.reviewed_at && (
            <p className="text-xs text-navy-700">
              Last reviewed on <strong>{activeGuide.reviewed_at}</strong>
              {activeGuide.reviewed_by ? ` by ${profilesById.get(activeGuide.reviewed_by) ?? activeGuide.reviewed_by}` : ''}.
            </p>
          )}

          {error && <ErrorBox message={error} />}
          {msg && <Notice>{msg}</Notice>}

          <div className="grid gap-3">
            {(
              [
                ['uses', 'General approved uses'],
                ['mechanism', 'Mechanism of action'],
                ['benefits', 'Potential benefits'],
                ['side_effects', 'Common side effects'],
                ['seriousAdverseEffects', 'Serious adverse effects'],
                ['contraindications', 'Contraindications'],
                ['precautions', 'Precautions'],
                ['pregnancy_info', 'Pregnancy & breastfeeding'],
                ['storage', 'Storage instructions'],
              ] as [keyof ReviewFormState, string][]
            ).map(([fieldKey, label]) => (
              <Field key={fieldKey} label={label}>
                <textarea
                  className={inputCls}
                  value={form[fieldKey]}
                  onChange={(e) => setForm({ ...form, [fieldKey]: e.target.value })}
                />
              </Field>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Clinical source">
              <SourceSelect
                sources={sources.data ?? []}
                value={form.source_id}
                onChange={(v) => setForm({ ...form, source_id: v })}
              />
            </Field>
            <Field label="Source reference (optional per-section via key: ref | ...)">
              <input
                className={inputCls}
                value={form.source_ref}
                onChange={(e) => setForm({ ...form, source_ref: e.target.value })}
                placeholder="e.g. MedlinePlus NLM: Acetaminophen; WHO EML"
              />
            </Field>
            <Field label="Review date (set automatically on approval if blank)">
              <input
                type="date"
                className={inputCls}
                value={form.reviewed_at}
                onChange={(e) => setForm({ ...form, reviewed_at: e.target.value })}
              />
            </Field>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn.primary} onClick={() => void submitReview('verified')}>
              Approve (Pharmacist-Reviewed)
            </button>
            <button type="button" className={btn.secondary} onClick={() => void submitReview('source_listed')}>
              Save as Source-Listed
            </button>
            <button type="button" className={btn.danger} onClick={() => void submitReview('unverified')}>
              Reject / Unverified
            </button>
          </div>
        </Card>
      )}
    </div>
  );
}

function CoverageTab() {
  const report = useAsync(async () => {
    const [meds, ings, guides] = await Promise.all([
      db.all<Medicine>('medicines'),
      db.all<{ medicine_id: string }>('medicine_ingredients'),
      db.all<{ medicine_id: string; reviewed_at?: string | null; verification?: string }>('medicine_guides'),
    ]);
    return computeCoverageReport(meds, new Set(ings.map((i) => i.medicine_id)), guides);
  }, []);

  if (report.loading) return <Spinner />;
  if (report.error) return <ErrorBox message={report.error} onRetry={report.reload} />;
  const s = report.data!;
  const pct = (n: number) => (s.totalMedicines ? `${((n / s.totalMedicines) * 100).toFixed(1)}%` : '0.0%');

  const downloadCsv = () => {
    const blob = new Blob([coverageToCsv(s)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `medicine-coverage-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const rows: [string, number, string][] = [
    ['Total medicines', s.totalMedicines, '100%'],
    ['Distinct generics', s.distinctGenerics, '—'],
    ['Distinct manufacturers', s.distinctManufacturers, '—'],
    ['Verified (admin/source reviewed)', s.verifiedCount, pct(s.verifiedCount)],
    ['Source-listed (registry import)', s.sourceListedCount, pct(s.sourceListedCount)],
    ['Unverified', s.unverifiedCount, pct(s.unverifiedCount)],
    ['With strength', s.withStrength, pct(s.withStrength)],
    ['With dosage form', s.withDosageForm, pct(s.withDosageForm)],
    ['With manufacturer', s.withManufacturer, pct(s.withManufacturer)],
    ['With DGDA DAR registration no.', s.withDarNo, pct(s.withDarNo)],
    ['With Bangla brand/generic name', s.withBanglaName, pct(s.withBanglaName)],
    ['With unit price (BDT)', s.withPrice, pct(s.withPrice)],
    ['With active ingredients mapped', s.withIngredients, pct(s.withIngredients)],
    ['With clinical guide monograph', s.withClinicalGuide, pct(s.withClinicalGuide)],
    ['With reviewed clinical guide', s.withReviewedGuide, pct(s.withReviewedGuide)],
  ];

  return (
    <Card className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-semibold">Catalogue data coverage report</h2>
          <p className="text-sm text-navy-500">Live field completeness and verification breakdown across all stored medicines.</p>
        </div>
        <button className={btn.secondary} onClick={downloadCsv}>Download coverage CSV</button>
      </div>
      <div className="table-wrap">
        <table className="w-full min-w-[440px] text-left text-sm">
          <thead>
            <tr className="border-b border-mint-200 text-xs uppercase tracking-wide text-navy-500">
              <th className="p-2.5">Metric</th>
              <th className="p-2.5">Count</th>
              <th className="p-2.5">Share</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, count, share]) => (
              <tr key={label} className="border-t border-mint-100">
                <td className="p-2.5 font-medium">{label}</td>
                <td className="p-2.5 font-semibold">{count}</td>
                <td className="p-2.5 text-navy-500">{share}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function InteractionsTab() {
  const sources = useSources();
  const list = useAsync(() => db.list<{ id: string; ingredient_a: string; ingredient_b: string; severity: string; description: string; description_bn?: string | null; evidence_level?: string | null; verified: boolean }>('drug_interactions', { order: ['created_at', false], limit: 100 }), []);
  const [f, setF] = useState({ a: '', b: '', severity: 'moderate', evidence_level: 'confirmed', description: '', description_bn: '', source_id: '', ref: '', verified: true });
  const [error, setError] = useState('');
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setError('');
    const [a, b] = [normalize(f.a), normalize(f.b)].sort();
    if (!a || !b || a === b) return setError('Enter two different ingredients.');
    try {
      await db.insert('drug_interactions', {
        ingredient_a: a,
        ingredient_b: b,
        severity: f.severity,
        evidence_level: f.evidence_level,
        description: f.description.trim(),
        description_bn: f.description_bn.trim() || null,
        source_id: f.source_id,
        source_ref: f.ref.trim() || null,
        verified: f.verified,
      });
      setF({ ...f, a: '', b: '', description: '', description_bn: '', ref: '' });
      list.reload();
    } catch (er) { setError((er as Error).message); }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[380px_1fr]">
      <Card className="h-fit"><h2 className="font-display text-xl font-semibold">Add interaction</h2>
        <form className="mt-4 grid gap-3" onSubmit={save}>
          <Notice tone="warn">Only enter interactions stated by a cited source. Each requires a source.</Notice>
          <Field label="Ingredient A"><input required className={inputCls} value={f.a} onChange={(e) => setF({ ...f, a: e.target.value })} /></Field>
          <Field label="Ingredient B"><input required className={inputCls} value={f.b} onChange={(e) => setF({ ...f, b: e.target.value })} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Severity"><select className={inputCls} value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}>{['minor', 'moderate', 'major', 'contraindicated'].map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Evidence level"><select className={inputCls} value={f.evidence_level} onChange={(e) => setF({ ...f, evidence_level: e.target.value })}><option value="confirmed">confirmed</option><option value="potential">potential</option><option value="incomplete">incomplete</option></select></Field>
          </div>
          <Field label="Description (English, source-backed)"><textarea required className={inputCls} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <Field label="Description (Bangla, optional)"><textarea className={inputCls} value={f.description_bn} onChange={(e) => setF({ ...f, description_bn: e.target.value })} /></Field>
          <Field label="Source"><SourceSelect required sources={sources.data ?? []} value={f.source_id} onChange={(v) => setF({ ...f, source_id: v })} /></Field>
          <Field label="Reference (page / section)"><input className={inputCls} value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} /></Field>
          <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" checked={f.verified} onChange={(e) => setF({ ...f, verified: e.target.checked })} />I checked this against the source (verified)</label>
          {error && <ErrorBox message={error} />}
          <button className={btn.primary}>Save</button>
        </form></Card>
      <Card>{list.loading ? <Spinner /> : !list.data?.length ? <EmptyState title="No interactions yet" text="Add source-backed interactions on the left." /> : <ul className="grid gap-2">{list.data.map((x) => <li key={x.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-mint-200 p-3 text-sm"><div className="min-w-0"><strong className="capitalize">{x.ingredient_a} + {x.ingredient_b}</strong> <Pill tone={x.verified ? 'green' : 'amber'}>{x.verified ? 'verified' : 'unverified'}</Pill> <Pill tone="red">{x.severity}</Pill> {x.evidence_level && <Pill tone="mint">{x.evidence_level}</Pill>}<p className="mt-1 break-words">{x.description}</p>{x.description_bn && <p className="mt-0.5 break-words text-xs text-navy-600">{x.description_bn}</p>}</div><button className={btn.danger} onClick={async () => { await db.remove('drug_interactions', x.id); list.reload(); }}>Delete</button></li>)}</ul>}</Card>
    </div>
  );
}

function PharmaciesTab() {
  const { user } = useAuth();
  const list = useAsync(() => db.list<{ id: string; name: string; address: string; phone?: string | null; opening_hours?: string | null; license_no?: string | null; verification_note?: string | null; approved: boolean }>('pharmacies', { order: ['created_at', false] }), []);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const importPharmacies = async (file?: File) => {
    if (!file || !user) return;
    setMsg(''); setError('');
    const rows = parseCsv(await file.text()); const h = rows[0]?.map((x) => x.trim().toLowerCase()) ?? [];
    if (!h.includes('name') || !h.includes('address')) return setError('CSV needs name and address columns (template: /templates/pharmacies_template.csv).');
    const c = (r: string[], n: string) => (h.includes(n) ? (r[h.indexOf(n)] ?? '').trim() : '');
    const areas = await db.all<{ id: string; district: string; locality: string }>('service_areas');
    const out: Record<string, unknown>[] = []; const bad: string[] = [];
    rows.slice(1).forEach((r, i) => {
      const name = c(r, 'name'), address = c(r, 'address');
      if (!name || !address) return bad.push(`line ${i + 2}: missing name/address`);
      const lat = c(r, 'lat') ? Number(c(r, 'lat')) : null, lng = c(r, 'lng') ? Number(c(r, 'lng')) : null;
      if ((lat != null && (isNaN(lat) || lat < 20 || lat > 27)) || (lng != null && (isNaN(lng) || lng < 87 || lng > 93))) return bad.push(`line ${i + 2}: coordinates outside Bangladesh`);
      const area = areas.find((a) => a.district.toLowerCase() === c(r, 'district').toLowerCase() && a.locality.toLowerCase() === c(r, 'locality').toLowerCase());
      out.push({ owner_id: user.id, name, phone: c(r, 'phone') || null, address, area_id: area?.id ?? null, lat, lng, approved: false });
    });
    try {
      if (out.length) await db.insert('pharmacies', out);
      setMsg(`Imported ${out.length} pharmacy row(s) as pending review.${bad.length ? ` ${bad.length} skipped: ${bad.slice(0, 5).join('; ')}` : ''}`);
      list.reload();
    } catch (e) { setError((e as Error).message); }
  };
  if (list.loading) return <Spinner />;
  if (list.error) return <ErrorBox message={list.error} onRetry={list.reload} />;
  return (
    <div className="grid gap-4">
      <Card className="grid gap-3">
        <Field label="Import verified pharmacies CSV (imported as Pending until manually approved)" hint="Template: /templates/pharmacies_template.csv — never import fabricated pharmacies."><input type="file" accept=".csv,text/csv" className={inputCls} onChange={(e) => { void importPharmacies(e.target.files?.[0]); e.target.value = ''; }} /></Field>
        {error && <ErrorBox message={error} />}{msg && <Notice>{msg}</Notice>}
      </Card>
      {!list.data?.length ? <EmptyState title="No pharmacies" text="Pharmacy owners’ submissions appear here for approval." /> : (
        <ul className="grid gap-3">{list.data.map((p) => <li key={p.id}><Card className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><p className="font-semibold">{p.name}</p><p className="break-words text-sm text-navy-500">{p.address}</p><div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-navy-600">{p.phone && <span>Phone: {p.phone}</span>}{p.opening_hours && <span>Hours: {p.opening_hours}</span>}{p.license_no && <span>License: {p.license_no}</span>}</div>{p.verification_note && <p className="mt-1 text-xs text-navy-500">Evidence: {p.verification_note}</p>}</div><div className="flex items-center gap-2"><Pill tone={p.approved ? 'green' : 'amber'}>{p.approved ? 'Approved' : 'Pending'}</Pill><button className={p.approved ? btn.secondary : btn.primary} onClick={async () => { await db.update('pharmacies', p.id, { approved: !p.approved }); list.reload(); }}>{p.approved ? 'Unapprove' : 'Approve'}</button></div></Card></li>)}</ul>
      )}
    </div>
  );
}

function AreasTab() {
  const list = useAsync(() => db.all<{ district: string; locality: string }>('service_areas'), []);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const importAreas = async (file?: File) => {
    if (!file) return; setMsg(''); setError('');
    const rows = parseCsv(await file.text()); const h = rows[0]?.map((x) => x.trim().toLowerCase()) ?? [];
    if (!h.includes('district') || !h.includes('locality')) return setError('CSV needs district and locality columns (lat, lng optional).');
    const c = (r: string[], n: string) => (h.includes(n) ? (r[h.indexOf(n)] ?? '').trim() : '');
    const out: Record<string, unknown>[] = []; const bad: string[] = [];
    rows.slice(1).forEach((r, i) => {
      const lat = c(r, 'lat') ? Number(c(r, 'lat')) : null, lng = c(r, 'lng') ? Number(c(r, 'lng')) : null;
      if (!c(r, 'district') || !c(r, 'locality')) return bad.push(`line ${i + 2}: missing district/locality`);
      if ((lat != null && (isNaN(lat) || lat < 20 || lat > 27)) || (lng != null && (isNaN(lng) || lng < 87 || lng > 93))) return bad.push(`line ${i + 2}: coordinates outside Bangladesh`);
      out.push({ district: c(r, 'district'), locality: c(r, 'locality'), lat, lng });
    });
    try { await db.insert('service_areas', out, { onConflict: 'district,locality', ignoreDuplicates: true }); setMsg(`Imported ${out.length} area(s). ${bad.length ? `${bad.length} skipped: ${bad.slice(0, 5).join('; ')}` : ''}`); list.reload(); } catch (e) { setError((e as Error).message); }
  };
  const districts = new Set((list.data ?? []).map((a) => a.district));
  return (
    <Card className="grid gap-4"><h2 className="font-display text-xl font-semibold">Service areas</h2>
      <p className="text-sm">{list.data?.length ?? 0} localities across {districts.size} districts.</p>
      <Field label="Import CSV (district, locality, lat, lng)" hint="Template: /templates/service_areas_template.csv"><input type="file" accept=".csv,text/csv" className={inputCls} onChange={(e) => { void importAreas(e.target.files?.[0]); e.target.value = ''; }} /></Field>
      {error && <ErrorBox message={error} />}{msg && <Notice>{msg}</Notice>}</Card>
  );
}

function UsersTab() {
  const { user } = useAuth();
  const list = useAsync(() => db.list<{ id: string; full_name: string | null; role: Role }>('profiles', { order: ['created_at', false], limit: 200 }), []);
  const [error, setError] = useState('');
  if (list.loading) return <Spinner />;
  return <Card><h2 className="mb-3 font-display text-xl font-semibold">Users</h2>{error && <ErrorBox message={error} />}<ul className="mt-3 grid gap-2">{list.data?.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="min-w-0 break-words">{p.full_name || p.id}</span><select className={`${inputCls} w-auto`} aria-label="Role" value={p.role} disabled={p.id === user?.id} onChange={async (e) => { try { await db.update('profiles', p.id, { role: e.target.value }); list.reload(); } catch (er) { setError((er as Error).message); } }}><option>user</option><option>pharmacy</option><option>admin</option></select></li>)}</ul></Card>;
}

function AuditTab() {
  const list = useAsync(() => db.list<{ id: number; user_id: string | null; action: string; table_name: string; record_id: string | null; created_at: string }>('audit_logs', { order: ['created_at', false], limit: 100 }), []);
  if (list.loading) return <Spinner />;
  if (list.error) return <ErrorBox message={list.error} />;
  return <Card><h2 className="mb-3 font-display text-xl font-semibold">Audit log</h2>{!list.data?.length ? <p className="text-sm text-navy-500">No entries.</p> : <div className="table-wrap"><table className="w-full min-w-[520px] text-left text-xs"><thead><tr><th className="p-2">Time</th><th className="p-2">Action</th><th className="p-2">Table</th><th className="p-2">Record</th></tr></thead><tbody>{list.data.map((a) => <tr key={a.id} className="border-t border-mint-100"><td className="p-2">{new Date(a.created_at).toLocaleString()}</td><td className="p-2">{a.action}</td><td className="p-2">{a.table_name}</td><td className="break-all p-2">{a.record_id}</td></tr>)}</tbody></table></div>}</Card>;
}
