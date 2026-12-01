import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { db } from '@/lib/db';
import {
  DETAIL_CLINICAL_SECTIONS,
  findRelatedMedicines,
  guideVerificationMeta,
  parsePregnancyBreastfeedingBlock,
  parseSectionSources,
  parseWarningsBlock,
  resolveClinicalGuide,
  type ClinicalSectionKey,
  type GuideOrigin,
} from '@/lib/guide';
import { loadIngredients, medicineLabel, type Guide, type Ingredient, type Medicine, type Source } from '@/lib/medicines';
import { normalizeEvidenceLevel, type InteractionRow } from '@/lib/safety';
import ProductImagePanel from '@/components/ProductImagePanel';
import { Card, EmptyState, ErrorBox, Notice, PageHeader, Pill, Spinner, VerifyBadge, btn, useAsync } from '@/components/ui';
import { useLang } from '@/lib/i18n';

const DEFAULT_OPEN = new Set<ClinicalSectionKey>(
  DETAIL_CLINICAL_SECTIONS.filter((s) => s.defaultOpen).map((s) => s.key),
);

export default function MedicineDetail() {
  const { id = '' } = useParams();
  const { lang, setLang, t } = useLang();
  const [openSections, setOpenSections] = useState<Set<ClinicalSectionKey>>(() => new Set(DEFAULT_OPEN));

  useEffect(() => {
    setOpenSections(new Set(DEFAULT_OPEN));
  }, [id]);

  const d = useAsync(async () => {
    const m = await db.get<Medicine>('medicines', id);
    if (!m) return null;

    const [ings, allGuides, interactions, allMeds, allIngs] = await Promise.all([
      loadIngredients([id]),
      db.all<Guide>('medicine_guides').catch(() => [] as Guide[]),
      db.all<InteractionRow>('drug_interactions', { eq: { verified: true } }),
      db.list<Medicine>('medicines', { order: ['brand_name'], limit: 500 }),
      db.list<Ingredient>('medicine_ingredients', { limit: 1000 }),
    ]);

    const resolved = resolveClinicalGuide(m, allMeds, allGuides);
    const guide = resolved.guide;
    const names = new Set(ings.map((i) => i.normalized_name));
    const mine = interactions.filter((x) => names.has(x.ingredient_a) || names.has(x.ingredient_b));
    const sourceIds = [
      m.source_id,
      guide?.source_id && !guide.source_id.startsWith('ref-src-') ? guide.source_id : null,
      ...mine.map((x) => x.source_id),
    ].filter(Boolean) as string[];
    const [sources, reviewerProfile] = await Promise.all([
      sourceIds.length ? db.list<Source>('medicine_sources', { in: { id: [...new Set(sourceIds)] } }) : Promise.resolve([]),
      guide?.reviewed_by
        ? db.get<{ id: string; full_name: string | null }>('profiles', guide.reviewed_by).catch(() => null)
        : Promise.resolve(null),
    ]);

    const sourceMap = new Map(sources.map((s) => [s.id, s]));
    if (resolved.externalSource) {
      sourceMap.set(resolved.externalSource.id, resolved.externalSource);
    }

    const related = findRelatedMedicines(m, ings, allMeds, allIngs, 6);

    return {
      m,
      ings,
      guide,
      guideOrigin: resolved.origin as GuideOrigin,
      genericLabel: resolved.genericLabel,
      inheritedFromBrand: resolved.inheritedFromBrand,
      mine,
      related,
      reviewerName: reviewerProfile?.full_name ?? null,
      sources: sourceMap,
    };
  }, [id]);

  const parsedWarnings = useMemo(
    () => parseWarningsBlock(d.data?.guide?.warnings),
    [d.data?.guide?.warnings],
  );
  const parsedPregnancy = useMemo(
    () => parsePregnancyBreastfeedingBlock(d.data?.guide?.pregnancy_info),
    [d.data?.guide?.pregnancy_info],
  );
  const parsedSources = useMemo(
    () => parseSectionSources(d.data?.guide?.source_ref),
    [d.data?.guide?.source_ref],
  );

  if (d.loading) return <Spinner />;
  if (d.error) return <ErrorBox message={d.error} onRetry={d.reload} />;
  if (!d.data) {
    return (
      <EmptyState
        title="Medicine not found"
        text="It may have been removed from the catalogue."
        action={
          <Link className={btn.primary} to="/app/guide">
            {t('Back to MediGuide')}
          </Link>
        }
      />
    );
  }

  const { m, ings, guide, guideOrigin, genericLabel, inheritedFromBrand, mine, related, reviewerName, sources } = d.data;
  const guideMeta = guideVerificationMeta(guide);
  const isPharmacistReviewed = guideMeta.state === 'pharmacist_reviewed';

  const renderSourceLink = (sid?: string | null) => {
    const s = sid ? sources.get(sid) : null;
    if (!s) return null;
    return s.url ? (
      <a className="font-medium text-emerald-800 underline" href={s.url} target="_blank" rel="noreferrer noopener">
        {s.name}
      </a>
    ) : (
      <span>{s.name}</span>
    );
  };

  const sectionContent = (key: ClinicalSectionKey): { text: string | null; unseparatedNote?: boolean } => {
    if (!guide) return { text: null };
    if (key === 'serious_adverse_effects') {
      if (parsedWarnings.seriousAdverseEffects) return { text: parsedWarnings.seriousAdverseEffects };
      if (!parsedWarnings.separated && parsedWarnings.precautions) {
        return { text: null, unseparatedNote: true };
      }
      return { text: null };
    }
    if (key === 'precautions') {
      return { text: parsedWarnings.precautions };
    }
    if (key === 'pregnancy_info') {
      return { text: parsedPregnancy.pregnancy };
    }
    if (key === 'breastfeeding_info') {
      if (parsedPregnancy.breastfeeding) return { text: parsedPregnancy.breastfeeding };
      if (!parsedPregnancy.separated && parsedPregnancy.pregnancy) return { text: parsedPregnancy.pregnancy };
      return { text: null };
    }
    const val = guide[key];
    return { text: typeof val === 'string' && val.trim() ? val.trim() : null };
  };

  const toggleSection = (key: ClinicalSectionKey) => {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allExpanded = openSections.size === DETAIL_CLINICAL_SECTIONS.length;

  const primaryTitle =
    lang === 'bn' && m.brand_name_bn
      ? `${m.brand_name_bn} (${m.brand_name})`
      : m.brand_name_bn
        ? `${m.brand_name} (${m.brand_name_bn})`
        : m.brand_name;

  const subtitleParts = [
    lang === 'bn' && m.generic_name_bn ? `${m.generic_name_bn} (${m.generic_name})` : m.generic_name,
    lang === 'en' && m.generic_name_bn ? m.generic_name_bn : '',
    m.strength,
    m.dosage_form,
  ].filter(Boolean);

  const guideSourceObj = guide?.source_id ? sources.get(guide.source_id) : null;
  const catSourceObj = m.source_id ? sources.get(m.source_id) : null;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link className={btn.secondary} to="/app/guide">
          ← {t('Back to MediGuide')}
        </Link>
        <div role="group" aria-label="Language switch" className="inline-flex rounded-xl border border-mint-200 bg-mint-50 p-1">
          <button
            type="button"
            onClick={() => setLang('en')}
            aria-pressed={lang === 'en'}
            className={`min-h-[44px] rounded-lg px-3.5 text-sm font-semibold transition ${
              lang === 'en' ? 'bg-white text-emerald-900 shadow-sm' : 'text-navy-700'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => setLang('bn')}
            aria-pressed={lang === 'bn'}
            className={`min-h-[44px] rounded-lg px-3.5 text-sm font-semibold transition ${
              lang === 'bn' ? 'bg-white text-emerald-900 shadow-sm' : 'text-navy-700'
            }`}
          >
            বাংলা
          </button>
        </div>
      </div>

      <PageHeader icon="book" title={primaryTitle} subtitle={subtitleParts.join(' · ')} />

      <div className="mb-4">
        <Notice tone="warn">
          <strong>Medical reference only:</strong> MediGuide displays catalogue and clinical reference records as documented in cited sources. It does{' '}
          <strong>not</strong> generate prescriptions, dosages, or temporary medicine suggestions.{' '}
          {t('Speak with a pharmacist or doctor before changing any medicine.')}
        </Notice>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_330px]">
        <div className="grid min-w-0 gap-4">
          <Card>
            <div className="grid gap-5 md:grid-cols-[240px_1fr]">
              <ProductImagePanel key={m.id} medicine={m} lang={lang} />

              <div className="min-w-0">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <VerifyBadge status={m.verification} />
                  {m.dgda_reg_no ? <Pill>DGDA DAR: {m.dgda_reg_no}</Pill> : <Pill tone="amber">DAR No. not recorded</Pill>}
                  {m.dosage_form && <Pill>{m.dosage_form}</Pill>}
                </div>

                <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                  {(
                    [
                      [t('Brand name'), m.brand_name_bn ? `${m.brand_name} · ${m.brand_name_bn}` : m.brand_name],
                      [t('Generic name'), m.generic_name_bn ? `${m.generic_name} · ${m.generic_name_bn}` : m.generic_name],
                      [t('Strength'), m.strength || t('Not recorded')],
                      [t('Dosage form'), m.dosage_form || t('Not recorded')],
                      [t('Manufacturer'), m.manufacturer || t('Not recorded')],
                      [
                        t('Price'),
                        m.price_bdt != null
                          ? m.verification === 'verified'
                            ? `৳${m.price_bdt} (verified)`
                            : `৳${m.price_bdt} (unverified)`
                          : t('Not recorded'),
                      ],
                    ] as [string, string][]
                  ).map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-navy-500">{k}</dt>
                      <dd className="break-words font-medium text-navy-900">{v}</dd>
                    </div>
                  ))}
                </dl>

                <h2 className="mt-5 text-xs font-semibold uppercase tracking-wide text-navy-500">{t('Active ingredients')}</h2>
                {ings.length ? (
                  <ul className="mt-1.5 flex flex-wrap gap-2">
                    {ings.map((i) => (
                      <li key={i.id}>
                        <Pill>
                          {i.ingredient_name} {i.strength}
                          {i.icd11_code ? ` · ICD-11 ${i.icd11_code}` : ''}
                        </Pill>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-navy-500">No ingredient breakdown recorded.</p>
                )}
              </div>
            </div>
          </Card>

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-semibold">{t('Clinical information')}</h2>
                <Pill tone={guideMeta.tone}>{t(guideMeta.label)}</Pill>
                {guide && guideOrigin !== 'direct_db' && (
                  <Pill tone="mint">{t('Generic-level clinical reference')}</Pill>
                )}
                <Pill tone={guide?.reviewed_at && isPharmacistReviewed ? 'green' : 'amber'}>
                  {guide?.reviewed_at ? `${t('Last reviewed date')}: ${guide.reviewed_at}` : t('Not yet pharmacist-reviewed')}
                </Pill>
              </div>
              {guide && (
                <button
                  type="button"
                  className={btn.secondary}
                  onClick={() =>
                    setOpenSections(allExpanded ? new Set() : new Set(DETAIL_CLINICAL_SECTIONS.map((s) => s.key)))
                  }
                >
                  {allExpanded ? t('Collapse all') : t('Expand all')}
                </button>
              )}
            </div>

            {!guide ? (
              <EmptyState
                title="Clinical monograph not yet recorded"
                text="This record currently contains regulatory/catalogue identification details only. MedicineKhoj never invents missing uses, warnings, contraindications, or storage instructions."
              />
            ) : (
              <div className="grid gap-3">
                {guideOrigin !== 'direct_db' && (
                  <Notice tone="info">
                    <strong>{t('Generic-level clinical reference')}:</strong> Displayed from authoritative NLM MedlinePlus / WHO Essential Medicines reference for <strong>{genericLabel}</strong>
                    {inheritedFromBrand ? ` (shared live generic monograph anchored with ${inheritedFromBrand})` : ''}. Formulation-specific strength, excipients, and prescribing indications must be verified for this specific brand.
                  </Notice>
                )}
                {!isPharmacistReviewed && (
                  <Notice tone="warn">
                    <strong>Source-listed vs. Pharmacist-reviewed:</strong> This clinical summary is currently{' '}
                    <strong>{guide.verification.replace('_', '-')}</strong> from its cited reference and has{' '}
                    <strong>not</strong> been individually signed off by a pharmacist. Always confirm with a registered doctor or pharmacist.
                  </Notice>
                )}

                {lang === 'bn' && (
                  <Notice>
                    মূল ক্লিনিক্যাল মনোগ্রাফটি এখনো ইংরেজি রেফারেন্স অনুযায়ী সংরক্ষিত আছে — ভুল তথ্য এড়াতে স্বয়ংক্রিয়ভাবে বাংলা দাবি তৈরি করা হয়নি। প্রয়োজনে{' '}
                    <Link className="font-semibold underline" to="/app/translate">
                      {t('Translate leaflet (MediTranslate)')}
                    </Link>{' '}
                    ব্যবহার করুন।
                  </Notice>
                )}

                <div className="divide-y divide-mint-200 rounded-xl border border-mint-200">
                  {DETAIL_CLINICAL_SECTIONS.map((sec) => {
                    const isOpen = openSections.has(sec.key);
                    const { text, unseparatedNote } = sectionContent(sec.key);
                    const lookupKey = sec.key === 'breastfeeding_info' ? 'pregnancy_info' : sec.key;
                    const secRef = parsedSources.perSection[lookupKey] ?? parsedSources.globalRef;
                    const headingColor =
                      sec.tone === 'danger'
                        ? 'text-red-800'
                        : sec.tone === 'warn'
                          ? 'text-amber-900'
                          : 'text-emerald-900';

                    return (
                      <section key={sec.key} className="bg-white first:rounded-t-xl last:rounded-b-xl">
                        <h3>
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() => toggleSection(sec.key)}
                            className="flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-mint-50"
                          >
                            <span className={`text-sm font-semibold ${headingColor}`}>{t(sec.title)}</span>
                            <span className="flex shrink-0 items-center gap-2 text-xs text-navy-500">
                              <span>{text ? (isOpen ? 'Hide' : 'Show') : 'Not recorded'}</span>
                              <span aria-hidden="true">{isOpen ? '−' : '+'}</span>
                            </span>
                          </button>
                        </h3>
                        {isOpen && (
                          <div className="border-t border-mint-100 bg-mint-50/40 px-4 py-3 text-sm">
                            {text ? (
                              <p className="whitespace-pre-line break-words text-navy-700">{text}</p>
                            ) : unseparatedNote ? (
                              <p className="text-navy-500">
                                Not separately itemized from general warnings in this source-listed summary — see <strong>{t('Precautions')}</strong> below.
                              </p>
                            ) : (
                              <p className="text-navy-500">Not recorded in the cited clinical reference for this medicine.</p>
                            )}

                            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-mint-100 pt-2 text-xs text-navy-500">
                              <span>
                                <strong>{t('Source references')}:</strong>{' '}
                                {renderSourceLink(guide.source_id) ?? 'None cited'}
                                {secRef ? ` · ${secRef}` : ''}
                              </span>
                              <span>· Status: {t(guideMeta.label)}</span>
                            </div>
                          </div>
                        )}
                      </section>
                    );
                  })}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-mint-50/40 px-4 py-3 text-sm">
                    <span className="font-semibold text-emerald-900">
                      Drug interactions ({mine.length} source-backed {mine.length === 1 ? 'record' : 'records'})
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <a href="#known-interactions" className="text-xs font-semibold text-emerald-800 underline">
                        Jump to interactions
                      </a>
                      <Link to={`/app/safe?ids=${m.id}`} className="text-xs font-semibold text-emerald-800 underline">
                        {t('Check interactions (MediSafe)')}
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </Card>

          <Card>
            <div id="known-interactions" className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">{t('Known drug interactions')}</h2>
              <Link className={`${btn.secondary} text-xs`} to={`/app/safe?ids=${m.id}`}>
                {t('Check interactions (MediSafe)')}
              </Link>
            </div>
            {mine.length === 0 ? (
              <p className="mt-2 text-sm text-navy-500">
                No verified, source-backed interactions are currently recorded in MedicineKhoj for this medicine’s ingredients. Absence of a recorded entry does not confirm no interaction exists — always verify with a doctor or pharmacist.
              </p>
            ) : (
              <ul className="mt-3 grid gap-2">
                {mine.map((x) => {
                  const ev = normalizeEvidenceLevel(x);
                  const isConfirmed = ev === 'confirmed';
                  return (
                    <li
                      key={x.id}
                      className={`rounded-xl border p-3 text-sm ${
                        isConfirmed ? 'border-red-200 bg-red-50' : 'border-amber-200 bg-amber-50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="capitalize">
                          {x.ingredient_a} + {x.ingredient_b}
                        </strong>
                        <Pill tone={isConfirmed ? 'red' : 'amber'}>
                          {isConfirmed ? 'Confirmed clinical evidence' : 'Potential / incomplete evidence'}
                        </Pill>
                        <Pill tone={x.severity === 'major' || x.severity === 'contraindicated' ? 'red' : 'amber'}>
                          {x.severity}
                        </Pill>
                        <Pill tone={x.verified && x.source_id ? 'mint' : 'amber'}>
                          {x.verified && x.source_id ? 'Source provenance verified' : 'Unverified source'}
                        </Pill>
                      </div>
                      <p className="mt-1 break-words text-navy-900">
                        {lang === 'bn' ? (x.description_bn || x.description) : x.description}
                      </p>
                      <p className="mt-1 text-xs text-navy-500">
                        Source: {renderSourceLink(x.source_id)}
                        {x.source_ref ? ` (${x.source_ref})` : ''} ·{' '}
                        {x.reviewed_at ? `Pharmacist-reviewed (${x.reviewed_at})` : 'Source-listed · Not yet pharmacist-reviewed'}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">{t('Related medicines')}</h2>
              <span className="text-xs text-navy-500">From live catalogue ({related.length})</span>
            </div>
            {related.length === 0 ? (
              <p className="text-sm text-navy-500">No other catalogue medicines currently share this generic, ingredient, or manufacturer.</p>
            ) : (
              <>
                <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  {related.map((rel) => (
                    <li key={rel.medicine.id}>
                      <Link
                        to={`/app/guide/${rel.medicine.id}`}
                        className="flex h-full flex-col justify-between gap-2 rounded-xl border border-mint-200 p-3 transition hover:border-emerald-600 hover:bg-mint-50/50"
                      >
                        <div className="min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <p className="min-w-0 break-words font-semibold text-navy-900">
                              {medicineLabel(rel.medicine)}
                              {rel.medicine.brand_name_bn ? ` (${rel.medicine.brand_name_bn})` : ''}
                            </p>
                            <VerifyBadge status={rel.medicine.verification} />
                          </div>
                          <p className="mt-0.5 break-words text-xs font-medium text-emerald-900">{rel.medicine.generic_name}</p>
                          <p className="text-xs text-navy-500">{rel.medicine.manufacturer || 'Manufacturer not recorded'}</p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <Pill tone={rel.relation === 'same_generic' ? 'green' : rel.relation === 'shared_ingredient' ? 'mint' : 'amber'}>
                            {t(rel.relationLabel)}
                          </Pill>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-navy-500">
                  Related medicines are listed strictly for reference. Different strengths, combination ingredients, or release forms are not interchangeable without clinical advice.
                </p>
              </>
            )}
          </Card>
        </div>

        <div className="grid h-fit gap-4">
          <Card>
            <h2 className="font-display text-lg font-semibold">{t('Sources & provenance')}</h2>
            <dl className="mt-3 grid gap-3 text-sm">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-navy-500">Catalogue source</dt>
                <dd className="break-words">
                  {renderSourceLink(m.source_id) ?? <span className="text-navy-500">None recorded</span>}
                  {m.source_ref && <span className="block text-xs text-navy-500">Ref: {m.source_ref}</span>}
                  {catSourceObj?.retrieved_at && (
                    <span className="block text-xs text-navy-500">Source retrieved: {catSourceObj.retrieved_at}</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-navy-500">Clinical guide source</dt>
                <dd className="break-words">
                  {renderSourceLink(guide?.source_id) ?? <span className="text-navy-500">None recorded</span>}
                  {guide?.source_ref && <span className="block text-xs text-navy-500">Ref: {guide.source_ref}</span>}
                  {guideSourceObj?.retrieved_at && (
                    <span className="block text-xs text-navy-500">Source retrieved: {guideSourceObj.retrieved_at}</span>
                  )}
                  {guideSourceObj?.licence_note && (
                    <span className="mt-1 block text-xs text-navy-500">{guideSourceObj.licence_note}</span>
                  )}
                </dd>
              </div>
              <div className="border-t border-mint-100 pt-2">
                <dt className="text-xs font-semibold uppercase tracking-wide text-navy-500">{t('Verification status')}</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  <Pill tone={guideMeta.tone}>{t(guideMeta.label)}</Pill>
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-navy-500">{t('Last reviewed date')}</dt>
                <dd className="text-sm font-medium text-navy-900">
                  {guide?.reviewed_at || 'Not yet pharmacist-reviewed'}
                </dd>
                {guide?.reviewed_by && (
                  <span className="block text-xs text-navy-500">
                    Reviewer: {reviewerName || 'Verified clinical reviewer on file'}
                  </span>
                )}
              </div>
            </dl>
          </Card>

          <Card className="grid gap-2">
            <Link className={btn.primary} to={`/app/find?medicine=${m.id}`}>
              {t('Find pharmacies')}
            </Link>
            <Link className={btn.secondary} to={`/app/compare?ids=${m.id}`}>
              {t('Compare medicine')}
            </Link>
            <Link className={btn.secondary} to={`/app/safe?ids=${m.id}`}>
              {t('Check interactions (MediSafe)')}
            </Link>
            <Link className={btn.secondary} to="/app/translate">
              {t('Translate leaflet (MediTranslate)')}
            </Link>
            <Link className={btn.secondary} to={`/app/guide?q=${encodeURIComponent(m.generic_name)}`}>
              Other {m.generic_name} brands
            </Link>
          </Card>

          <Notice tone="warn">
            {t('Speak with a pharmacist or doctor before changing any medicine.')} Medicines sharing a generic name are not automatically interchangeable.
          </Notice>
        </div>
      </div>
    </>
  );
}
