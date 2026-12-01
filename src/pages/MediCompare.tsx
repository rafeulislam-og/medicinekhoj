import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Card,
  EmptyState,
  ErrorBox,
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
import { resolveClinicalGuide } from '@/lib/guide';
import { loadIngredients, medicineLabel, type Guide, type Ingredient, type Medicine, type Source } from '@/lib/medicines';
import { analyzeComparisonDifferences, buildComparisonRows, formatComparisonExport } from '@/lib/compare';
import { useIdsParam } from './MediSafe';

interface SavedComparisonRecord {
  id: string;
  user_id: string;
  title?: string | null;
  medicine_ids: string[];
  created_at: string;
}

export default function MediCompare() {
  const { user } = useAuth();
  const { lang, setLang } = useLang();
  const isBn = lang === 'bn';

  const [tab, setTab] = useState<'compare' | 'saved'>('compare');
  const [meds, setMeds] = useState<Medicine[]>([]);
  useIdsParam(setMeds);

  const [ing, setIng] = useState<Ingredient[]>([]);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [allCatalogMeds, setAllCatalogMeds] = useState<Medicine[]>([]);
  const [sourcesById, setSourcesById] = useState<Record<string, Source>>({});
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const [limitNotice, setLimitNotice] = useState('');
  const [saveTitle, setSaveTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  const [savedList, setSavedList] = useState<SavedComparisonRecord[]>([]);
  const [savedLoading, setSavedLoading] = useState(false);
  const [savedErr, setSavedErr] = useState('');
  const [catalogById, setCatalogById] = useState<Record<string, Medicine>>({});

  useEffect(() => {
    db.list<Source>('medicine_sources')
      .then((srcs) => setSourcesById(Object.fromEntries(srcs.map((s) => [s.id, s]))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!meds.length) {
      setIng([]);
      setGuides([]);
      return;
    }
    const ids = meds.map((m) => m.id);
    setLoading(true);
    setErr('');
    Promise.all([
      loadIngredients(ids),
      db.list<Guide>('medicine_guides', { in: { medicine_id: ids } }),
      db.list<Medicine>('medicines', { limit: 500 }).catch(() => [] as Medicine[]),
    ])
      .then(async ([loadedIng, directGuides, catalogMeds]) => {
        let allGuides = directGuides;
        if (directGuides.length < ids.length) {
          const broader = await db.list<Guide>('medicine_guides', { limit: 500 }).catch(() => [] as Guide[]);
          if (broader.length) allGuides = broader;
        }
        setIng(loadedIng);
        setGuides(allGuides);
        setAllCatalogMeds(catalogMeds);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load comparison details'))
      .finally(() => setLoading(false));
  }, [meds]);

  const loadSaved = async () => {
    if (!user) return;
    setSavedLoading(true);
    setSavedErr('');
    try {
      const rows = await db.list<SavedComparisonRecord>('medicine_comparisons', {
        eq: { user_id: user.id },
        order: ['created_at', false],
        limit: 30,
      });
      setSavedList(rows);
      const ids = [...new Set(rows.flatMap((r) => r.medicine_ids ?? []))];
      if (ids.length) {
        const fetched = await db.list<Medicine>('medicines', { in: { id: ids } });
        setCatalogById(Object.fromEntries(fetched.map((m) => [m.id, m])));
      }
    } catch (e) {
      setSavedErr(e instanceof Error ? e.message : 'Failed to load saved comparisons');
    } finally {
      setSavedLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'saved' && user) {
      void loadSaved();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, user?.id]);

  const ingredientsByMed = useMemo(() => {
    const map: Record<string, Ingredient[]> = {};
    for (const item of ing) {
      map[item.medicine_id] = [...(map[item.medicine_id] ?? []), item];
    }
    return map;
  }, [ing]);

  const { guidesByMed, mergedSourcesById } = useMemo(() => {
    const gMap: Record<string, Guide> = {};
    const sMap: Record<string, Source> = { ...sourcesById };
    const pool = allCatalogMeds.length ? allCatalogMeds : meds;
    for (const m of meds) {
      const resolved = resolveClinicalGuide(m, pool, guides);
      if (resolved.guide) gMap[m.id] = resolved.guide;
      if (resolved.externalSource) sMap[resolved.externalSource.id] = resolved.externalSource;
    }
    return { guidesByMed: gMap, mergedSourcesById: sMap };
  }, [meds, allCatalogMeds, guides, sourcesById]);

  const rows = useMemo(
    () => buildComparisonRows(meds, ingredientsByMed, guidesByMed, mergedSourcesById, lang),
    [meds, ingredientsByMed, guidesByMed, mergedSourcesById, lang],
  );
  const analysis = useMemo(() => analyzeComparisonDifferences(meds, rows), [meds, rows]);
  const visibleRows = useMemo(
    () => (onlyDifferences ? rows.filter((r) => r.differs) : rows),
    [rows, onlyDifferences],
  );

  const addMedicine = (m: Medicine) => {
    setLimitNotice('');
    setMeds((prev) => {
      if (prev.some((x) => x.id === m.id)) return prev;
      if (prev.length >= 6) {
        setLimitNotice(isBn ? 'একসাথে সর্বোচ্চ ৬টি ওষুধ তুলনা করা যাবে।' : 'You can compare up to 6 medicines at a time.');
        return prev;
      }
      return [...prev, m];
    });
  };

  const saveComparison = async () => {
    if (!user || meds.length < 2) return;
    setSaving(true);
    setSavedNotice('');
    setErr('');
    const ids = meds.map((m) => m.id);
    const titleVal = saveTitle.trim() || null;
    try {
      await db.insert('medicine_comparisons', { medicine_ids: ids, ...(titleVal ? { title: titleVal } : {}) });
      setSaveTitle('');
      setSavedNotice(isBn ? 'তুলনা আপনার ব্যক্তিগত ইতিহাসে সংরক্ষিত হয়েছে।' : 'Comparison saved to your account.');
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (msg.toLowerCase().includes('title')) {
        try {
          await db.insert('medicine_comparisons', { medicine_ids: ids });
          setSaveTitle('');
          setSavedNotice(isBn ? 'তুলনা সংরক্ষিত হয়েছে।' : 'Comparison saved to your account.');
        } catch (inner) {
          setErr(inner instanceof Error ? inner.message : 'Failed to save comparison');
        }
      } else {
        setErr(msg || 'Failed to save comparison');
      }
    } finally {
      setSaving(false);
    }
  };

  const deleteSaved = async (id: string) => {
    try {
      await db.remove('medicine_comparisons', id);
      setSavedList((prev) => prev.filter((item) => item.id !== id));
    } catch (e) {
      setSavedErr(e instanceof Error ? e.message : 'Failed to delete saved comparison');
    }
  };

  const loadSavedComparison = async (item: SavedComparisonRecord) => {
    try {
      const fetched = await db.list<Medicine>('medicines', { in: { id: item.medicine_ids } });
      const order = new Map(item.medicine_ids.map((id, idx) => [id, idx]));
      fetched.sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));
      setMeds(fetched);
      setTab('compare');
    } catch (e) {
      setSavedErr(e instanceof Error ? e.message : 'Failed to load saved comparison');
    }
  };

  const exportTxt = () => {
    const content = formatComparisonExport(meds, rows, lang);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medicompare-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const verificationBadgeTone = (state?: 'pharmacist_reviewed' | 'source_listed' | 'unverified' | 'missing') => {
    if (state === 'pharmacist_reviewed') return 'green';
    if (state === 'source_listed') return 'mint';
    return 'amber';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 pb-4">
        <div className="[&>div]:mb-0 [&>div]:border-b-0 [&>div]:pb-0">
          <PageHeader
            icon="scale"
            title="MediCompare"
            subtitle={
              isBn
                ? 'পাশাপাশি ২ থেকে ৬টি ওষুধের গঠন, মাত্রা, মূল্য, সতর্কতা ও তথ্যসূত্র তুলনা করুন।'
                : 'Side-by-side comparison of 2 to 6 medicines across formulation, clinical fields, verified pricing, and source attribution.'
            }
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={`${btn.secondary} text-xs`} onClick={() => setLang(isBn ? 'en' : 'bn')}>
            {isBn ? 'English' : 'বাংলা'}
          </button>
          {meds.length >= 2 && (
            <>
              <button type="button" className={`${btn.secondary} text-xs`} onClick={() => window.print()}>
                {isBn ? 'প্রিন্ট' : 'Print'}
              </button>
              <button type="button" className={`${btn.secondary} text-xs`} onClick={exportTxt}>
                {isBn ? 'এক্সপোর্ট .txt' : 'Export .txt'}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="inline-flex w-fit flex-wrap gap-1 rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-sm">
        <button type="button" className={tab === 'compare' ? btn.primary : 'inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-sm font-semibold text-navy-600 transition hover:bg-mint-50 hover:text-emerald-900'} onClick={() => setTab('compare')}>
          {isBn ? 'ওষুধ তুলনা করুন' : 'Compare Medicines'}
        </button>
        <button type="button" className={tab === 'saved' ? btn.primary : 'inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-sm font-semibold text-navy-600 transition hover:bg-mint-50 hover:text-emerald-900'} onClick={() => setTab('saved')}>
          {isBn ? 'সংরক্ষিত তুলনা' : 'Saved Comparisons'}
        </button>
      </div>

      {tab === 'saved' ? (
        !user ? (
          <SignInPrompt />
        ) : (
          <Card>
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-navy-900">
                {isBn ? 'সংরক্ষিত তুলনা তালিকা' : 'Your saved comparisons'}
              </h2>
              <button type="button" className={`${btn.secondary} text-xs`} onClick={() => void loadSaved()}>
                {isBn ? 'রিফ্রেশ' : 'Refresh'}
              </button>
            </div>
            {savedErr && <ErrorBox message={savedErr} />}
            {savedLoading ? (
              <Spinner />
            ) : !savedList.length ? (
              <EmptyState
                title={isBn ? 'এখনো কোনো তুলনা সংরক্ষিত নেই' : 'No saved comparisons yet'}
                text={
                  isBn
                    ? 'ওষুধ তুলনা করে সংরক্ষণ করলে এখানে দেখা যাবে।'
                    : 'Compare 2 to 6 medicines and click Save comparison to keep them here.'
                }
              />
            ) : (
              <ul className="space-y-3">
                {savedList.map((item) => {
                  const labels = (item.medicine_ids ?? []).map((id) => catalogById[id]?.brand_name ?? id);
                  return (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-mint-200 bg-mint-50/70 p-3.5"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="font-semibold text-navy-900">
                          {item.title || (labels.length ? labels.join(' vs ') : isBn ? 'ওষুধ তুলনা' : 'Saved comparison')}
                        </p>
                        <p className="text-xs text-navy-500">
                          {new Date(item.created_at).toLocaleString()} · {item.medicine_ids.length} {isBn ? 'টি ওষুধ' : 'products'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={`${btn.secondary} text-xs`} onClick={() => void loadSavedComparison(item)}>
                          {isBn ? 'খুলুন' : 'Load'}
                        </button>
                        <button type="button" className={`${btn.danger} text-xs`} onClick={() => void deleteSaved(item.id)}>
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
            <MedicinePicker
              id="medicompare-picker"
              onSelect={addMedicine}
              placeholder={isBn ? 'তুলনার জন্য ওষুধ খুঁজুন (২–৬টি)' : 'Search medicine to add (2 to 6 products)'}
            />
            {limitNotice && <p className="mt-2 text-sm font-medium text-amber-800">{limitNotice}</p>}
            {meds.length > 0 && (
              <div className="mt-4 space-y-3 border-t border-mint-100 pt-4">
                <div className="flex flex-wrap gap-2">
                  {meds.map((m) => (
                    <span
                      key={m.id}
                      className="inline-flex min-h-[36px] items-center gap-2 rounded-full bg-mint-50 px-3 py-1 text-sm font-medium text-navy-800 ring-1 ring-mint-200"
                    >
                      <span>{medicineLabel(m)}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setLimitNotice('');
                          setMeds((prev) => prev.filter((x) => x.id !== m.id));
                        }}
                        aria-label={`Remove ${m.brand_name}`}
                        className="rounded-full px-1 text-navy-500 hover:text-red-700"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>

                {meds.length >= 2 && (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    {user ? (
                      <div className="flex flex-1 flex-wrap items-center gap-2">
                        <input
                          className={`${inputCls} max-w-xs`}
                          value={saveTitle}
                          onChange={(e) => setSaveTitle(e.target.value)}
                          placeholder={isBn ? 'তুলনার শিরোনাম (ঐচ্ছিক)' : 'Optional comparison title'}
                          aria-label="Comparison title"
                        />
                        <button type="button" className={btn.primary} onClick={() => void saveComparison()} disabled={saving}>
                          {saving ? (isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...') : isBn ? 'তুলনা সংরক্ষণ করুন' : 'Save comparison'}
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs text-navy-600">
                        {isBn ? 'তুলনা সংরক্ষণ করতে ' : 'Sign in to save comparisons — '}
                        <Link to="/auth" className="font-semibold text-emerald-700 hover:underline">
                          {isBn ? 'সাইন ইন করুন' : 'Sign in'}
                        </Link>
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className={onlyDifferences ? btn.primary : btn.secondary}
                        onClick={() => setOnlyDifferences((v) => !v)}
                      >
                        {onlyDifferences
                          ? isBn
                            ? 'সব ১৪টি সারি দেখান'
                            : 'Show all 14 rows'
                          : isBn
                            ? `শুধু পার্থক্য (${analysis.differingCount})`
                            : `Only differences (${analysis.differingCount})`}
                      </button>
                      <Link to={`/app/safe?ids=${meds.map((m) => m.id).join(',')}`} className={btn.secondary}>
                        {isBn ? 'MediSafe-এ যাচাই করুন' : 'Check in MediSafe'}
                      </Link>
                    </div>
                  </div>
                )}
                {savedNotice && <Notice tone="info">{savedNotice}</Notice>}
              </div>
            )}
          </Card>

          {err && <ErrorBox message={err} />}

          {meds.length < 2 ? (
            <EmptyState
              title={isBn ? 'তুলনার জন্য কমপক্ষে ২টি ওষুধ নির্বাচন করুন' : 'Pick at least two medicines'}
              text={
                isBn
                  ? '২ থেকে ৬টি ওষুধ নির্বাচন করলে মাত্রা, ডোজ ফর্ম, রিলিজ ধরন, মূল্য, সতর্কতা ও তথ্যসূত্র পাশাপাশি দেখা যাবে।'
                  : 'Select 2 to 6 medicines above to compare all 14 clinical, formulation, pricing, and source rows.'
              }
            />
          ) : loading ? (
            <Spinner />
          ) : (
            <div className="space-y-4">
              <Notice tone="warn">
                <p className="font-semibold">
                  {isBn
                    ? 'একই জেনেরিক মানেই সরাসরি বিকল্প নয়'
                    : 'Shared generic does not guarantee interchangeability'}
                </p>
                <p className="mt-1">
                  {isBn
                    ? 'দুটি ওষুধে একই জেনেরিক থাকলেও মাত্রা, ডোজ ফর্ম, রিলিজ ধরন বা এক্সিপিয়েন্টের কারণে সেগুলো সরাসরি বিকল্প নাও হতে পারে। ওষুধ পরিবর্তনের আগে অবশ্যই ফার্মাসিস্ট বা চিকিৎসকের পরামর্শ নিন।'
                    : 'Two products with the same generic name may still differ in strength, dosage form, release mechanism, or excipients. Never substitute or switch products without consulting a licensed pharmacist or doctor.'}
                </p>
              </Notice>

              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-mint-200 bg-white px-4 py-3 text-sm text-navy-700 shadow-card">
                <Pill tone="mint">
                  {isBn
                    ? `${analysis.differingCount} / ${analysis.totalRows} সারিতে পার্থক্য`
                    : `${analysis.differingCount} of ${analysis.totalRows} rows differ`}
                </Pill>
                {analysis.allSameGeneric && (
                  <Pill tone="amber">{isBn ? 'একই জেনেরিক গ্রুপ' : 'Same generic name'}</Pill>
                )}
                <span className="text-xs text-navy-500">
                  {isBn
                    ? 'অনুপস্থিত ক্লিনিক্যাল তথ্য বা মূল্য কখনোই অনুমান করে দেখানো হয় না।'
                    : 'Missing clinical sections or unverified prices are always shown as Not available.'}
                </span>
              </div>

              {/* Desktop side-by-side table */}
              <div className="hidden overflow-x-auto rounded-2xl border border-mint-200 bg-white shadow-card md:block">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead className="bg-mint-50/70 text-xs uppercase text-navy-500">
                    <tr>
                      <th className="w-48 px-4 py-3 font-semibold">{isBn ? 'তুলনার ক্ষেত্র' : 'Attribute'}</th>
                      {meds.map((m) => (
                        <th key={m.id} className="px-4 py-3 font-bold text-navy-900">
                          <Link to={`/app/guide/${m.id}`} className="hover:text-emerald-700 hover:underline">
                            {m.brand_name}
                          </Link>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-mint-100">
                    {visibleRows.map((row) => (
                      <tr key={row.key} className={row.differs ? 'bg-mint-50/40' : undefined}>
                        <th className="px-4 py-3 align-top font-semibold text-navy-700">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{row.label}</span>
                            {row.differs && <Pill tone="amber">{isBn ? 'ভিন্ন' : 'Differs'}</Pill>}
                          </div>
                        </th>
                        {row.values.map((val, idx) => (
                          <td key={`${row.key}-${meds[idx].id}`} className="px-4 py-3 align-top text-navy-800">
                            {row.key === 'verification' && row.verificationStates ? (
                              <Pill tone={verificationBadgeTone(row.verificationStates[idx])}>
                                {val ?? (isBn ? 'তথ্য উপলব্ধ নয়' : 'Not available')}
                              </Pill>
                            ) : val ? (
                              <span>{val}</span>
                            ) : (
                              <span className="text-navy-400">{isBn ? 'তথ্য উপলব্ধ নয়' : 'Not available'}</span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile stacked cards */}
              <div className="space-y-3 md:hidden">
                {visibleRows.map((row) => (
                  <Card key={row.key} className={row.differs ? 'border-amber-200 bg-mint-50/30' : undefined}>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-navy-900">{row.label}</h3>
                      {row.differs && <Pill tone="amber">{isBn ? 'ভিন্ন' : 'Differs'}</Pill>}
                    </div>
                    <dl className="space-y-2 text-sm">
                      {meds.map((m, idx) => {
                        const val = row.values[idx];
                        return (
                          <div key={`${row.key}-m-${m.id}`} className="rounded-lg bg-mint-50/70 p-2.5">
                            <dt className="text-xs font-semibold text-navy-500">{m.brand_name}</dt>
                            <dd className="mt-0.5 text-navy-800">
                              {row.key === 'verification' && row.verificationStates ? (
                                <Pill tone={verificationBadgeTone(row.verificationStates[idx])}>
                                  {val ?? (isBn ? 'তথ্য উপলব্ধ নয়' : 'Not available')}
                                </Pill>
                              ) : (
                                val ?? <span className="text-navy-400">{isBn ? 'তথ্য উপলব্ধ নয়' : 'Not available'}</span>
                              )}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  </Card>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
