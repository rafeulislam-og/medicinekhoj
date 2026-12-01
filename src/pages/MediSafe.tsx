import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Icon,
  Notice,
  PageHeader,
  Pill,
  SignInPrompt,
  Spinner,
  btn,
  inputCls,
} from '@/components/ui';
import MedicinePicker from '@/components/MedicinePicker';
import { useAuth } from '@/lib/auth';
import { db } from '@/lib/db';
import { useLang } from '@/lib/i18n';
import { loadIngredients, medicineLabel, type Ingredient, type Medicine, type Source } from '@/lib/medicines';
import {
  buildSafetySummaryText,
  coverage,
  duplicateIngredients,
  findCategorizedInteractions,
  findExternalWatchouts,
  findTherapeuticOverlaps,
  findUnlistedIngredientHits,
  interactionSeverityLabel,
  type InteractionRow,
} from '@/lib/safety';

export function useIdsParam(set: (m: Medicine[]) => void) {
  const [params] = useSearchParams();
  const ids = params.get('ids');
  useEffect(() => {
    if (!ids) return;
    const list = ids
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6);
    if (!list.length) return;
    db.list<Medicine>('medicines', { in: { id: list } })
      .then((rows) => {
        const order = new Map(list.map((id, idx) => [id, idx]));
        rows.sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));
        set(rows);
      })
      .catch(() => {});
  }, [ids, set]);
}

interface SafetyCheckRecord {
  id: string;
  user_id: string;
  title?: string | null;
  medicine_ids: string[];
  unknown_medicines: string[];
  summary?: {
    medicineNames?: string[];
    duplicateCount?: number;
    confirmedCount?: number;
    potentialCount?: number;
    coverageCovered?: number;
    coverageTotal?: number;
  };
  created_at: string;
}

function isMissingSafetyChecksTable(message: string) {
  const lower = message.toLowerCase();
  return lower.includes('safety_checks') && (lower.includes('does not exist') || lower.includes('schema cache') || lower.includes('could not find'));
}

export default function MediSafe() {
  const { user } = useAuth();
  const { lang, setLang } = useLang();
  const isBn = lang === 'bn';

  const [tab, setTab] = useState<'checker' | 'history'>('checker');
  const [meds, setMeds] = useState<Medicine[]>([]);
  useIdsParam(setMeds);

  const [unknownInput, setUnknownInput] = useState('');
  const [unknownMeds, setUnknownMeds] = useState<string[]>([]);
  const [checkTitle, setCheckTitle] = useState('');

  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [rows, setRows] = useState<InteractionRow[]>([]);
  const [sourcesById, setSourcesById] = useState<Record<string, Source>>({});
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [history, setHistory] = useState<SafetyCheckRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyErr, setHistoryErr] = useState('');
  const [medsById, setMedsById] = useState<Record<string, Medicine>>({});
  const pickerInputRef = useRef<HTMLInputElement | null>(null);

  const focusPicker = () => {
    pickerInputRef.current?.focus();
    pickerInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  useEffect(() => {
    db.list<Source>('medicine_sources')
      .then((srcs) => setSourcesById(Object.fromEntries(srcs.map((s) => [s.id, s]))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!meds.length) {
      setIngredients([]);
      setRows([]);
      setErr('');
      return;
    }
    setLoading(true);
    setErr('');
    Promise.all([
      loadIngredients(meds.map((m) => m.id)),
      db.list<InteractionRow>('drug_interactions', { eq: { verified: true } }),
    ])
      .then(([ing, int]) => {
        setIngredients(ing);
        setRows(int);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load interaction data'))
      .finally(() => setLoading(false));
  }, [meds]);

  const loadHistory = async () => {
    if (!user) return;
    setHistoryLoading(true);
    setHistoryErr('');
    try {
      const checks = await db.list<SafetyCheckRecord>('safety_checks', {
        eq: { user_id: user.id },
        order: ['created_at', false],
        limit: 30,
      });
      setHistory(checks);
      const allIds = [...new Set(checks.flatMap((c) => c.medicine_ids ?? []))];
      if (allIds.length) {
        const fetched = await db.list<Medicine>('medicines', { in: { id: allIds } });
        setMedsById(Object.fromEntries(fetched.map((m) => [m.id, m])));
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to load safety check history';
      setHistoryErr(
        isMissingSafetyChecksTable(msg)
          ? isBn
            ? 'সুরক্ষা পরীক্ষার ইতিহাস সংরক্ষণের জন্য ডাটাবেসে মাইগ্রেশন 0008 (sql_editor_phase9_medisafe_compare.sql) চালানো প্রয়োজন।'
            : 'Safety Check History requires running Phase 9 migration 0008 (sql_editor_phase9_medisafe_compare.sql) on your database.'
          : msg,
      );
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      void loadHistory();
    } else {
      setHistory([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, user?.id]);

  const dup = useMemo(() => duplicateIngredients(ingredients), [ingredients]);
  const categorized = useMemo(() => findCategorizedInteractions(ingredients, rows), [ingredients, rows]);
  const cov = useMemo(() => coverage(ingredients, rows), [ingredients, rows]);
  const externalWatchouts = useMemo(() => findExternalWatchouts(ingredients, rows), [ingredients, rows]);
  const therapeuticOverlaps = useMemo(() => {
    const dbPairKeys = new Set(categorized.all.map((h) => `${h.row.ingredient_a}|${h.row.ingredient_b}`));
    return findTherapeuticOverlaps(ingredients).filter((ov) => {
      const a = ov.ingredients[0].trim().toLowerCase();
      const b = ov.ingredients[1].trim().toLowerCase();
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      return !dbPairKeys.has(key);
    });
  }, [ingredients, categorized]);
  const unlistedHits = useMemo(() => findUnlistedIngredientHits(ingredients, unknownMeds, rows), [ingredients, unknownMeds, rows]);

  const medById = useMemo(() => Object.fromEntries(meds.map((m) => [m.id, m])), [meds]);
  const ingredientsByMed = useMemo(() => {
    const map: Record<string, Ingredient[]> = {};
    for (const ing of ingredients) {
      map[ing.medicine_id] = [...(map[ing.medicine_id] ?? []), ing];
    }
    return map;
  }, [ingredients]);

  const addUnknown = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = unknownInput.trim();
    if (!cleaned) return;
    if (!unknownMeds.some((x) => x.toLowerCase() === cleaned.toLowerCase())) {
      setUnknownMeds((prev) => [...prev, cleaned]);
    }
    setUnknownInput('');
  };

  const saveSafetyCheck = async () => {
    if (!user || (!meds.length && !unknownMeds.length)) return;
    setSaving(true);
    setSavedNotice('');
    setErr('');
    try {
      await db.insert('safety_checks', {
        title: checkTitle.trim() || null,
        medicine_ids: meds.map((m) => m.id),
        unknown_medicines: unknownMeds,
        summary: {
          medicineNames: meds.map((m) => m.brand_name),
          duplicateCount: dup.length,
          confirmedCount: categorized.confirmed.length + unlistedHits.filter((h) => h.evidenceLevel === 'confirmed').length,
          potentialCount:
            categorized.potential.length +
            therapeuticOverlaps.length +
            unlistedHits.filter((h) => h.evidenceLevel !== 'confirmed').length,
          coverageCovered: cov.covered,
          coverageTotal: cov.total,
        },
      });
      setCheckTitle('');
      setSavedNotice(isBn ? 'সুরক্ষা পরীক্ষা ব্যক্তিগত ইতিহাসে সংরক্ষিত হয়েছে।' : 'Safety check saved to your private history.');
      void loadHistory();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to save safety check';
      setErr(
        isMissingSafetyChecksTable(msg)
          ? isBn
            ? 'ব্যক্তিগত ইতিহাস সংরক্ষণের আগে ডাটাবেসে sql_editor_phase9_medisafe_compare.sql চালান।'
            : 'Run sql_editor_phase9_medisafe_compare.sql in Supabase SQL Editor before saving history.'
          : msg,
      );
    } finally {
      setSaving(false);
    }
  };

  const deleteHistoryItem = async (id: string) => {
    try {
      await db.remove('safety_checks', id);
      setHistory((prev) => prev.filter((item) => item.id !== id));
    } catch (e) {
      setHistoryErr(e instanceof Error ? e.message : 'Failed to delete item');
    }
  };

  const reopenHistoryItem = async (item: SafetyCheckRecord) => {
    setUnknownMeds(item.unknown_medicines ?? []);
    if (item.medicine_ids?.length) {
      try {
        const fetched = await db.list<Medicine>('medicines', { in: { id: item.medicine_ids } });
        setMeds(fetched);
      } catch {
        setMeds([]);
      }
    } else {
      setMeds([]);
    }
    setTab('checker');
  };

  const exportTextReport = () => {
    const text = buildSafetySummaryText({
      medicineNames: meds.map((m) => medicineLabel(m)),
      unknownMedicines: unknownMeds,
      duplicateCount: dup.length,
      confirmedCount: categorized.confirmed.length + unlistedHits.filter((h) => h.evidenceLevel === 'confirmed').length,
      potentialCount:
        categorized.potential.length +
        therapeuticOverlaps.length +
        unlistedHits.filter((h) => h.evidenceLevel !== 'confirmed').length,
      coverageCovered: cov.covered,
      coverageTotal: cov.total,
      lang,
    });
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medisafe-check-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderInteractionCard = (
    hit: { row: InteractionRow; medicineA: string; medicineB: string; evidenceLevel: 'confirmed' | 'potential' | 'incomplete' },
    tone: 'danger' | 'warn',
  ) => {
    const sev = interactionSeverityLabel(hit.row);
    const srcName = hit.row.source_id ? sourcesById[hit.row.source_id]?.name : null;
    const medAName = medById[hit.medicineA]?.brand_name ?? hit.row.ingredient_a;
    const medBName = medById[hit.medicineB]?.brand_name ?? hit.row.ingredient_b;
    const isReviewed = Boolean(hit.row.reviewed_at);

    const boxCls =
      tone === 'danger'
        ? 'rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-950'
        : 'rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950';

    return (
      <div key={hit.row.id} className={boxCls}>
        <div className="mb-2 flex flex-wrap items-center gap-2 font-semibold">
          <span>
            {medAName} ({hit.row.ingredient_a}) + {medBName} ({hit.row.ingredient_b})
          </span>
          <Pill tone={hit.evidenceLevel === 'confirmed' ? 'red' : 'amber'}>
            {hit.evidenceLevel === 'confirmed'
              ? isBn
                ? 'নিশ্চিত মিথস্ক্রিয়া'
                : 'Confirmed interaction'
              : isBn
                ? 'সম্ভাব্য / অসম্পূর্ণ প্রমাণ'
                : 'Potential / incomplete evidence'}
          </Pill>
          <Pill tone={sev ? (sev === 'major' || sev === 'contraindicated' ? 'red' : 'amber') : 'navy'}>
            {sev
              ? isBn
                ? `তীব্রতা: ${sev}`
                : `Severity: ${sev}`
              : isBn
                ? 'তীব্রতা যাচাইকৃত নয়'
                : 'Severity unverified'}
          </Pill>
        </div>
        <div className="space-y-2">
          <p className="font-medium text-navy-900">
            {isBn ? (hit.row.description_bn || hit.row.description) : hit.row.description}
          </p>
          {isBn && hit.row.description_bn && (
            <p className="text-xs text-navy-700">English: {hit.row.description}</p>
          )}
          {!isBn && hit.row.description_bn && (
            <p className="text-xs text-navy-700">বাংলা: {hit.row.description_bn}</p>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-black/10 pt-2 text-xs text-navy-700">
            <span>
              <strong>{isBn ? 'তথ্যসূত্র:' : 'Source:'}</strong> {srcName || 'Verified source'}
              {hit.row.source_ref ? ` — ${hit.row.source_ref}` : ''}
            </span>
            <span>
              <strong>{isBn ? 'যাচাইকরণ:' : 'Verification:'}</strong>{' '}
              {isReviewed
                ? `${isBn ? 'ফার্মাসিস্ট-পর্যালোচিত' : 'Pharmacist-reviewed'} (${hit.row.reviewed_at})`
                : isBn
                  ? 'উৎস-তালিকাভুক্ত · ফার্মাসিস্ট-পর্যালোচিত নয়'
                  : 'Source-listed · Not pharmacist-reviewed'}
            </span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 pb-4">
        <div className="[&>div]:mb-0 [&>div]:border-b-0 [&>div]:pb-0">
          <PageHeader
            icon="shield"
            title="MediSafe"
            subtitle={
              isBn
                ? 'যাচাইকৃত সক্রিয় উপাদান ডুপ্লিকেশন ও উৎস-সমর্থিত ওষুধ মিথস্ক্রিয়া যাচাইকারী।'
                : 'Source-backed drug interaction and duplicate active-ingredient checker.'
            }
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={`${btn.secondary} text-xs`}
            onClick={() => setLang(isBn ? 'en' : 'bn')}
          >
            {isBn ? 'English' : 'বাংলা'}
          </button>
          {(meds.length > 0 || unknownMeds.length > 0) && (
            <button type="button" className={`${btn.secondary} text-xs`} onClick={exportTextReport}>
              {isBn ? 'রিপোর্ট ডাউনলোড' : 'Export .txt'}
            </button>
          )}
        </div>
      </div>

      <div className="inline-flex w-fit flex-wrap gap-1 rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-sm">
        <button
          type="button"
          className={tab === 'checker' ? btn.primary : 'inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-sm font-semibold text-navy-600 transition hover:bg-mint-50 hover:text-emerald-900'}
          onClick={() => setTab('checker')}
        >
          {isBn ? 'মিথস্ক্রিয়া যাচাইকারী' : 'Interaction Checker'}
        </button>
        <button
          type="button"
          className={tab === 'history' ? btn.primary : 'inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-sm font-semibold text-navy-600 transition hover:bg-mint-50 hover:text-emerald-900'}
          onClick={() => setTab('history')}
        >
          {isBn ? 'সুরক্ষা পরীক্ষার ইতিহাস' : 'Safety Check History'}
        </button>
      </div>

      {tab === 'history' ? (
        !user ? (
          <SignInPrompt />
        ) : (
          <Card>
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-navy-900">
                {isBn ? 'আপনার ব্যক্তিগত সুরক্ষা পরীক্ষার ইতিহাস' : 'Your private safety check history'}
              </h2>
              <button type="button" className={`${btn.secondary} text-xs`} onClick={() => void loadHistory()}>
                {isBn ? 'রিফ্রেশ' : 'Refresh'}
              </button>
            </div>
            {historyErr && <ErrorBox message={historyErr} />}
            {historyLoading ? (
              <Spinner />
            ) : !history.length ? (
              <EmptyState
                title={isBn ? 'এখনো কোনো সংরক্ষিত পরীক্ষা নেই' : 'No saved safety checks yet'}
                text={
                  isBn
                    ? 'ওষুধ যাচাই করে "ইতিহাসে সংরক্ষণ করুন" চাপলে এখানে সংরক্ষিত থাকবে।'
                    : 'Run a check in the Interaction Checker tab and save it for quick reference.'
                }
              />
            ) : (
              <ul className="space-y-3">
                {history.map((item) => {
                  const names = (item.medicine_ids ?? [])
                    .map((id) => medsById[id]?.brand_name ?? id)
                    .concat(item.unknown_medicines ?? []);
                  return (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-mint-200 bg-mint-50/70 p-3.5"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="font-semibold text-navy-900">
                          {item.title || (names.length ? names.join(' + ') : isBn ? 'সুরক্ষা পরীক্ষা' : 'Safety check')}
                        </p>
                        <p className="text-xs text-navy-500">
                          {new Date(item.created_at).toLocaleString()} ·{' '}
                          {isBn
                            ? `ডুপ্লিকেট: ${item.summary?.duplicateCount ?? 0} · নিশ্চিত: ${item.summary?.confirmedCount ?? 0} · সম্ভাব্য: ${item.summary?.potentialCount ?? 0}`
                            : `Duplicates: ${item.summary?.duplicateCount ?? 0} · Confirmed: ${item.summary?.confirmedCount ?? 0} · Potential: ${item.summary?.potentialCount ?? 0}`}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={`${btn.secondary} text-xs`} onClick={() => void reopenHistoryItem(item)}>
                          {isBn ? 'পুনরায় খুলুন' : 'Load check'}
                        </button>
                        <button type="button" className={`${btn.danger} text-xs`} onClick={() => void deleteHistoryItem(item.id)}>
                          {isBn ? 'মুছুন' : 'Delete'}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )
      ) : (
        <>
          <Card>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-navy-600">
                  {isBn
                    ? `নির্বাচিত: ${meds.length}টি তালিকাভুক্ত ওষুধ${unknownMeds.length ? ` + ${unknownMeds.length}টি তালিকাবিহীন` : ''}`
                    : `Selected: ${meds.length} catalogue ${meds.length === 1 ? 'medicine' : 'medicines'}${unknownMeds.length ? ` + ${unknownMeds.length} unlisted` : ''}`}
                </p>
                {(meds.length > 0 || unknownMeds.length > 0) && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={`${btn.secondary} text-xs`} onClick={focusPicker}>
                      + {isBn ? 'আরেকটি ওষুধ যোগ করুন' : 'Add another medicine'}
                    </button>
                    <button
                      type="button"
                      className={`${btn.secondary} text-xs`}
                      onClick={() => {
                        setMeds([]);
                        setUnknownMeds([]);
                        setSavedNotice('');
                      }}
                    >
                      {isBn ? 'সব মুছুন' : 'Clear all'}
                    </button>
                  </div>
                )}
              </div>

              <Field label={isBn ? 'তালিকা থেকে ওষুধ যোগ করুন (জোড়া যাচাইয়ের জন্য ২ বা তার বেশি)' : 'Add medicines from catalogue (select 2 or more to check pairs)'}>
                <MedicinePicker
                  id="medisafe-picker"
                  inputRef={pickerInputRef}
                  showBrowseOnFocus
                  excludeIds={meds.map((m) => m.id)}
                  placeholder={
                    meds.length === 0
                      ? 'Search first medicine (e.g., Napa, Seclo, Amdocal, Zimax)...'
                      : 'Add a second medicine to check interactions...'
                  }
                  onSelect={(m) => setMeds((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]))}
                />
              </Field>

              <form onSubmit={addUnknown} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Field label={isBn ? 'তালিকাভুক্ত নয় এমন ওষুধ বা উপাদান (যেমন: Warfarin, Simvastatin)' : 'Optional unlisted medicine or active ingredient (e.g., Warfarin, Simvastatin)'}>
                    <input
                      id="unknown-med-input"
                      className={inputCls}
                      value={unknownInput}
                      onChange={(e) => setUnknownInput(e.target.value)}
                      placeholder={isBn ? 'যেমন: Warfarin বা অজানা ভেষজ' : 'e.g., Warfarin, Simvastatin, or herbal supplement'}
                    />
                  </Field>
                </div>
                <button type="submit" className={btn.secondary}>
                  {isBn ? 'তালিকাবিহীন যোগ করুন' : 'Add unlisted'}
                </button>
              </form>
            </div>

            {(meds.length > 0 || unknownMeds.length > 0) && (
              <div className="mt-5 space-y-3 border-t border-mint-100 pt-4">
                <div className="flex flex-wrap gap-2">
                  {meds.map((m) => (
                    <span
                      key={m.id}
                      className="inline-flex min-h-[36px] items-center gap-2 rounded-full bg-mint-50 px-3 py-1 text-sm font-medium text-navy-800 ring-1 ring-mint-200"
                    >
                      <span>
                        {m.brand_name}
                        {m.brand_name_bn ? ` (${m.brand_name_bn})` : ''} · {m.strength}
                      </span>
                      <button
                        type="button"
                        onClick={() => setMeds((prev) => prev.filter((x) => x.id !== m.id))}
                        aria-label={`Remove ${m.brand_name}`}
                        className="rounded-full px-1 text-navy-500 hover:text-red-700"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                  {unknownMeds.map((u) => (
                    <span
                      key={u}
                      className="inline-flex min-h-[36px] items-center gap-2 rounded-full bg-amber-50 px-3 py-1 text-sm font-medium text-amber-900 ring-1 ring-amber-200"
                    >
                      <span>
                        {u} ({isBn ? 'তালিকাভুক্ত নয়' : 'Unlisted'})
                      </span>
                      <button
                        type="button"
                        onClick={() => setUnknownMeds((prev) => prev.filter((x) => x !== u))}
                        aria-label={`Remove ${u}`}
                        className="rounded-full px-1 text-amber-800 hover:text-red-700"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>

                {meds.length > 0 && (
                  <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                    {meds.map((m) => {
                      const medIngs = ingredientsByMed[m.id] ?? [];
                      return (
                        <div key={m.id} className="rounded-xl border border-mint-200 bg-mint-50/70 p-3 text-sm">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-bold text-navy-900">
                                {m.brand_name}
                                {m.brand_name_bn ? ` (${m.brand_name_bn})` : ''}
                              </p>
                              <p className="text-xs text-navy-600">
                                {m.generic_name}
                                {m.generic_name_bn ? ` (${m.generic_name_bn})` : ''} · {m.strength}
                              </p>
                            </div>
                            <Link to={`/app/guide/${m.id}`} className="text-xs font-semibold text-emerald-700 hover:underline">
                              MediGuide
                            </Link>
                          </div>
                          <p className="mt-2 text-xs text-navy-700">
                            <strong>{isBn ? 'সক্রিয় উপাদান:' : 'Active ingredients:'}</strong>{' '}
                            {medIngs.length
                              ? medIngs.map((i) => `${i.ingredient_name}${i.strength ? ` (${i.strength})` : ''}`).join(', ')
                              : isBn
                                ? 'তালিকায় উল্লেখ নেই'
                                : 'Not listed in active ingredients table'}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
                  {user ? (
                    <div className="flex flex-1 flex-wrap items-center gap-2">
                      <input
                        className={`${inputCls} max-w-xs`}
                        value={checkTitle}
                        onChange={(e) => setCheckTitle(e.target.value)}
                        placeholder={isBn ? 'ঐচ্ছিক নাম (যেমন: সকালের ওষুধ)' : 'Optional label (e.g., Morning routine)'}
                        aria-label="Safety check label"
                      />
                      <button type="button" className={btn.primary} onClick={() => void saveSafetyCheck()} disabled={saving}>
                        {saving ? (isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...') : isBn ? 'ইতিহাসে সংরক্ষণ করুন' : 'Save safety check'}
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-navy-600">
                      {isBn ? 'সুরক্ষা পরীক্ষা সংরক্ষণ করতে ' : 'Sign in to save checks privately — '}
                      <Link to="/auth" className="font-semibold text-emerald-700 hover:underline">
                        {isBn ? 'সাইন ইন করুন' : 'Sign in'}
                      </Link>
                    </p>
                  )}
                  {meds.length >= 2 && (
                    <Link to={`/app/compare?ids=${meds.map((m) => m.id).join(',')}`} className={btn.secondary}>
                      {isBn ? 'MediCompare-এ তুলনা করুন' : 'Compare in MediCompare'}
                    </Link>
                  )}
                </div>
                {savedNotice && <Notice tone="info">{savedNotice}</Notice>}
              </div>
            )}
          </Card>

          {err && <ErrorBox message={err} />}

          {unknownMeds.length > 0 && (
            <Notice tone="warn">
              <p className="font-semibold">
                {isBn
                  ? `তালিকাবিহীন ওষুধ যুক্ত হয়েছে: ${unknownMeds.join(', ')}`
                  : `Unlisted medicine warning: ${unknownMeds.join(', ')}`}
              </p>
              <p className="mt-1">
                {isBn
                  ? 'তালিকাভুক্ত নয় এমন ওষুধের সক্রিয় উপাদান বা মিথস্ক্রিয়া স্বয়ংক্রিয়ভাবে যাচাই করা যায়নি। নামের মিল দেখে কখনোই নিরাপদ মনে করবেন না—প্যাকেট দেখে বা ফার্মাসিস্টের সাথে যাচাই করুন।'
                  : 'Unlisted medicines cannot be checked automatically against catalogue ingredients or verified interactions. Never infer safety or interactions from name similarity—verify the active ingredients with a licensed pharmacist.'}
              </p>
            </Notice>
          )}

          {!meds.length && !unknownMeds.length ? (
            <EmptyState
              title={isBn ? 'ওষুধ নির্বাচন করুন' : 'Select medicines to check'}
              text={
                isBn
                  ? 'উপরের সার্চ বক্স থেকে এক বা একাধিক ওষুধ নির্বাচন করুন; একসাথে নিলে ডুপ্লিকেট উপাদান ও যাচাইকৃত মিথস্ক্রিয়া দেখা যাবে।'
                  : 'Select one or more catalogue medicines above to inspect active ingredients, duplicate ingredients, and source-backed interactions.'
              }
            />
          ) : loading ? (
            <Spinner />
          ) : meds.length > 0 ? (
            <div className="space-y-4">
              {meds.length === 1 && unlistedHits.length === 0 && (
                <Card className="border-amber-300 bg-amber-50/70">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <p className="font-display text-base font-bold text-amber-950">
                        {isBn
                          ? '১টি ওষুধ নির্বাচিত — মিথস্ক্রিয়া যাচাইয়ের জন্য কমপক্ষে ২টি ওষুধ প্রয়োজন'
                          : '1 medicine selected — add another medicine to check pairwise interactions'}
                      </p>
                      <p className="text-sm text-amber-900">
                        {isBn
                          ? 'জোড়া-ভিত্তিক মিথস্ক্রিয়া বা ডুপ্লিকেট উপাদান পরীক্ষা করতে দ্বিতীয় একটি ওষুধ নির্বাচন করুন। নিচে এই ওষুধের একক উপাদান ও সাধারণ রেফারেন্স সতর্কতা দেখা যাচ্ছে।'
                          : 'Pairwise interaction and duplicate-ingredient checking cannot run with a single medicine. Select a second medicine or add an ingredient name (e.g., Warfarin or Simvastatin) above.'}
                      </p>
                    </div>
                    <button type="button" className={`${btn.primary} shrink-0`} onClick={focusPicker}>
                      + {isBn ? 'দ্বিতীয় ওষুধ নির্বাচন করুন' : 'Select second medicine'}
                    </button>
                  </div>
                </Card>
              )}

              {(meds.length >= 2 || unlistedHits.length > 0) && (
                <Card className="border-mint-200 bg-white">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-base font-bold text-navy-900">
                      {isBn ? 'মিথস্ক্রিয়া যাচাইয়ের ফলাফল' : 'Interaction check summary'}
                    </h2>
                    <span className="text-xs text-navy-500">
                      {isBn
                        ? `যাচাইকৃত জোড়া: ${cov.covered}/${cov.total}`
                        : `DB pair coverage: ${cov.covered}/${cov.total}`}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl bg-mint-50 p-3">
                      <p className="text-xs font-medium text-navy-500">{isBn ? 'ওষুধ পরীক্ষিত' : 'Medicines checked'}</p>
                      <p className="mt-0.5 text-lg font-bold text-navy-900">{meds.length + unknownMeds.length}</p>
                    </div>
                    <div className={`rounded-xl p-3 ${dup.length > 0 ? 'bg-amber-50' : 'bg-mint-50'}`}>
                      <p className="text-xs font-medium text-navy-500">{isBn ? 'ডুপ্লিকেট উপাদান' : 'Duplicate ingredients'}</p>
                      <p className="mt-0.5 text-lg font-bold text-navy-900">{dup.length}</p>
                    </div>
                    <div className={`rounded-xl p-3 ${categorized.confirmed.length + unlistedHits.filter((h) => h.evidenceLevel === 'confirmed').length > 0 ? 'bg-red-50' : 'bg-mint-50'}`}>
                      <p className="text-xs font-medium text-navy-500">{isBn ? 'নিশ্চিত সতর্কতা' : 'Verified pair alerts'}</p>
                      <p className="mt-0.5 text-lg font-bold text-navy-900">
                        {categorized.confirmed.length + unlistedHits.filter((h) => h.evidenceLevel === 'confirmed').length}
                      </p>
                    </div>
                    <div className={`rounded-xl p-3 ${categorized.potential.length + therapeuticOverlaps.length + unlistedHits.filter((h) => h.evidenceLevel !== 'confirmed').length > 0 ? 'bg-amber-50' : 'bg-mint-50'}`}>
                      <p className="text-xs font-medium text-navy-500">{isBn ? 'সম্ভাব্য / একই শ্রেণি' : 'Potential / class flags'}</p>
                      <p className="mt-0.5 text-lg font-bold text-navy-900">
                        {categorized.potential.length + therapeuticOverlaps.length + unlistedHits.filter((h) => h.evidenceLevel !== 'confirmed').length}
                      </p>
                    </div>
                  </div>
                </Card>
              )}

              {dup.map((d) => (
                <Notice key={d.ingredient} tone="warn">
                  <p className="font-semibold">
                    {isBn
                      ? `একই সক্রিয় উপাদান একাধিক ওষুধে: ${d.name}`
                      : `Duplicate active ingredient: ${d.name}`}
                  </p>
                  <p className="mt-1">
                    {isBn
                      ? `একাধিক নির্বাচিত ওষুধে ${d.name} রয়েছে (${d.medicineIds.map((id) => medById[id]?.brand_name ?? id).join(', ')})। অনিচ্ছাকৃত অতিরিক্ত ডোজ এড়াতে ফার্মাসিস্ট বা চিকিৎসকের সাথে যাচাই করুন।`
                      : `Multiple selected medicines contain ${d.name} (${d.medicineIds.map((id) => medById[id]?.brand_name ?? id).join(', ')}). Confirm with a pharmacist or doctor to avoid unintended duplicate dosing.`}
                  </p>
                </Notice>
              ))}

              {meds.length >= 2 && (
                <>
                  {categorized.confirmed.map((h) => renderInteractionCard(h, 'danger'))}
                  {categorized.potential.map((h) => renderInteractionCard(h, 'warn'))}
                </>
              )}

              {unlistedHits.map((u) =>
                renderInteractionCard(
                  {
                    row: {
                      ...u.row,
                      source_ref: `${u.row.source_ref ? `${u.row.source_ref} · ` : ''}Matched via unlisted input "${u.unlistedName}"`,
                    },
                    medicineA: u.medicineId,
                    medicineB: u.unlistedName,
                    evidenceLevel: u.evidenceLevel,
                  },
                  u.evidenceLevel === 'confirmed' ? 'danger' : 'warn',
                ),
              )}

              {therapeuticOverlaps.map((ov) => (
                <div key={ov.id} className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                  <div className="mb-2 flex flex-wrap items-center gap-2 font-semibold">
                    <span>
                      {medById[ov.medicineIds[0]]?.brand_name ?? ov.ingredients[0]} ({ov.ingredients[0]}) +{' '}
                      {medById[ov.medicineIds[1]]?.brand_name ?? ov.ingredients[1]} ({ov.ingredients[1]})
                    </span>
                    <Pill tone="amber">{isBn ? 'সম্ভাব্য / একই শ্রেণির ওষুধ' : 'Potential / Same-class overlap'}</Pill>
                    <Pill tone="navy">{isBn ? ov.classNameBn : ov.className}</Pill>
                  </div>
                  <p className="font-medium text-navy-900">{isBn ? ov.descriptionBn : ov.description}</p>
                  {isBn && <p className="mt-1 text-xs text-navy-700">English: {ov.description}</p>}
                  {!isBn && <p className="mt-1 text-xs text-navy-700">বাংলা: {ov.descriptionBn}</p>}
                  <p className="mt-2 border-t border-black/10 pt-2 text-xs text-navy-700">
                    <strong>{isBn ? 'তথ্যসূত্র:' : 'Source:'}</strong> {ov.sourceRef} ·{' '}
                    {isBn ? 'উৎস-তালিকাভুক্ত · ফার্মাসিস্ট-পর্যালোচিত নয়' : 'Source-listed clinical guidance · Not pharmacist-reviewed'}
                  </p>
                </div>
              ))}

              {meds.length >= 2 &&
                categorized.confirmed.length === 0 &&
                categorized.potential.length === 0 &&
                therapeuticOverlaps.length === 0 &&
                unlistedHits.length === 0 && (
                  <Notice tone="info">
                    <p className="font-semibold">
                      {isBn
                        ? 'তালিকাভুক্ত নিশ্চিত বা সম্ভাব্য মিথস্ক্রিয়া পাওয়া যায়নি'
                        : 'No recorded interaction match found in current verified dataset'}
                    </p>
                    <p className="mt-1">
                      {isBn
                        ? `নির্বাচিত ওষুধগুলোর মধ্যে ${cov.covered}/${cov.total}টি উপাদান-জোড়া বর্তমানে যাচাইকৃত ডাটাবেসে নথিভুক্ত আছে। তথ্যভান্ডার অসম্পূর্ণ হওয়ায় এটি একসাথে খাওয়ার নিরাপত্তার প্রমাণ নয়।`
                        : `Checked ${cov.total} distinct active-ingredient ${cov.total === 1 ? 'pair' : 'pairs'} (${cov.covered} covered in the verified interaction table). Absence of a match NEVER proves two medicines are safe together.`}
                    </p>
                  </Notice>
                )}

              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h2 className="font-display text-base font-bold text-navy-900">
                      {isBn ? 'তথ্যভান্ডারের সীমাবদ্ধতা ও নিরাপত্তা ঘোষণা' : 'Dataset coverage & clinical safety notice'}
                    </h2>
                    <p className="text-sm text-navy-700">
                      {meds.length >= 2 ? (
                        isBn ? (
                          <>
                            নির্বাচিত {cov.total}টি উপাদান-জোড়ার মধ্যে যাচাইকৃত রেফারেন্স ডাটাবেসে{' '}
                            <strong>{cov.covered}</strong>টি জোড়ার তথ্য আছে।
                          </>
                        ) : (
                          <>
                            Verified reference dataset currently covers <strong>{cov.covered}</strong> of{' '}
                            <strong>{cov.total}</strong> distinct active-ingredient pair{cov.total === 1 ? '' : 's'} among your selected medicines.
                          </>
                        )
                      ) : isBn ? (
                        'কমপক্ষে ২টি ওষুধ নির্বাচন করলে জোড়া-ভিত্তিক মিথস্ক্রিয়া যাচাই করা হয়।'
                      ) : (
                        'Select a second medicine to check pair-wise interactions across selected products.'
                      )}
                    </p>
                  </div>
                  <Pill tone="amber">{isBn ? 'অসম্পূর্ণ তথ্যভান্ডার' : 'Incomplete dataset'}</Pill>
                </div>

                <div className="mt-4">
                  <Notice tone="info">
                    <p className="font-semibold">
                      {isBn
                        ? 'মিথস্ক্রিয়া না পাওয়া মানেই নিরাপদ নয়'
                        : 'Absence of a database hit never establishes safety'}
                    </p>
                    <p className="mt-1">
                      {isBn
                        ? 'এই তথ্যভান্ডারটি অসম্পূর্ণ এবং কেবল যাচাইকৃত উৎসের নির্দিষ্ট কিছু মিথস্ক্রিয়া অন্তর্ভুক্ত করে। নামের সাদৃশ্য থেকে কখনোই মিথস্ক্রিয়া অনুমান করা হয় না এবং ডোজ পরিবর্তনের পরামর্শ দেওয়া হয় না। যেকোনো সিদ্ধান্তের আগে নিবন্ধিত ফার্মাসিস্ট বা চিকিৎসকের পরামর্শ নিন।'
                        : 'This interaction dataset is incomplete and cannot establish overall safety. Never treat a lack of reported interactions as proof that medicines are safe together, never infer safety from name similarity, and never change or stop a dose without consulting a licensed pharmacist or doctor.'}
                    </p>
                  </Notice>
                </div>

                {externalWatchouts.length > 0 && (
                  <div className="mt-4 space-y-2 border-t border-mint-100 pt-4">
                    <h3 className="text-sm font-bold text-navy-900">
                      {isBn
                        ? 'অন্যান্য ওষুধ বা উপাদানের সাথে উল্লেখিত সতর্কতা (রেফারেন্স)'
                        : 'Reference watch-outs involving other substances'}
                    </h3>
                    <p className="text-xs text-navy-600">
                      {isBn
                        ? 'নিচের তথ্যগুলো কেবল নির্বাচিত ওষুধের উপাদান সম্পর্কে রেফারেন্স সতর্কতা—যদি আপনি নিচের দ্বিতীয় উপাদানটিও গ্রহণ করেন তবে চিকিৎসককে জানান।'
                        : 'These are verified reference pairs for your selected ingredient(s) if taken alongside another listed medicine or substance.'}
                    </p>
                    <ul className="space-y-2">
                      {externalWatchouts.map((w) => {
                        const sev = interactionSeverityLabel(w.row);
                        const srcName = w.row.source_id ? sourcesById[w.row.source_id]?.name : null;
                        return (
                          <li
                            key={`${w.medicineId}-${w.row.id}`}
                            className="rounded-xl border border-mint-200 bg-mint-50/70 p-3 text-sm"
                          >
                            <div className="flex flex-wrap items-center gap-2 font-semibold text-navy-900">
                              <span>
                                {medById[w.medicineId]?.brand_name} ({w.matchedIngredient}) ↔ {w.otherIngredient}
                              </span>
                              <Pill tone={w.evidenceLevel === 'confirmed' ? 'red' : 'amber'}>
                                {w.evidenceLevel === 'confirmed'
                                  ? isBn
                                    ? 'নিশ্চিত প্রমাণ'
                                    : 'Confirmed evidence'
                                  : isBn
                                    ? 'সম্ভাব্য / অসম্পূর্ণ প্রমাণ'
                                    : 'Potential evidence'}
                              </Pill>
                              <Pill tone={sev ? 'amber' : 'navy'}>
                                {sev ? (isBn ? `তীব্রতা: ${sev}` : `Severity: ${sev}`) : 'Severity unverified'}
                              </Pill>
                            </div>
                            <p className="mt-1 text-xs text-navy-700">
                              {isBn ? (w.row.description_bn || w.row.description) : w.row.description}
                            </p>
                            <p className="mt-1 text-[11px] text-navy-500">
                              {srcName || 'Verified source'} ·{' '}
                              {w.row.reviewed_at
                                ? `${isBn ? 'পর্যালোচিত' : 'Reviewed'}: ${w.row.reviewed_at}`
                                : isBn
                                  ? 'উৎস-তালিকাভুক্ত'
                                  : 'Source-listed'}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-mint-50 p-3 text-xs text-navy-700">
                  <Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                  <p>
                    <strong>{isBn ? 'চিকিৎসক বা ফার্মাসিস্ট পরামর্শ:' : 'Consultation guidance:'}</strong>{' '}
                    {isBn
                      ? 'আপনার সব ওষুধ, ভিটামিন ও ভেষজ উপাদানের তালিকা নিয়ে ফার্মাসিস্ট বা চিকিৎসকের সাথে কথা বলুন। নিজ উদ্যোগে ডোজ বাড়াবেন, কমাবেন বা বন্ধ করবেন না।'
                      : 'Share your full list of prescription medicines, OTC products, caffeine/supplements, and health conditions with a licensed pharmacist or doctor before making any changes.'}
                  </p>
                </div>
              </Card>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
