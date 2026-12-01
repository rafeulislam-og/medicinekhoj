/** MediCompare pure comparison helpers across all 14 clinical, formulation, pricing, and source rows. */
import { guideVerificationMeta, parseSectionSources, parseWarningsBlock } from './guide';
import type { Guide, Ingredient, Medicine, Source } from './medicines';

export type ComparisonRowKey =
  | 'brand'
  | 'generic'
  | 'ingredients'
  | 'strength'
  | 'dosage_form'
  | 'release_mechanism'
  | 'manufacturer'
  | 'price'
  | 'uses'
  | 'side_effects'
  | 'warnings'
  | 'contraindications'
  | 'sources'
  | 'verification';

export interface ComparisonRow {
  key: ComparisonRowKey;
  label: string;
  values: (string | null)[];
  differs: boolean;
  verificationStates?: ('pharmacist_reviewed' | 'source_listed' | 'unverified' | 'missing')[];
}

const RELEASE_PATTERNS: readonly { pattern: RegExp; label: string }[] = [
  { pattern: /\b(extended[- ]release|xr|er|xl)\b/i, label: 'Extended-release' },
  { pattern: /\b(sustained[- ]release|sr)\b/i, label: 'Sustained-release' },
  { pattern: /\b(controlled[- ]release|cr)\b/i, label: 'Controlled-release' },
  { pattern: /\b(modified[- ]release|mr)\b/i, label: 'Modified-release' },
  { pattern: /\b(delayed[- ]release|dr|enteric[- ]coated)\b/i, label: 'Delayed-release / enteric-coated' },
  { pattern: /\b(film[- ]coated)\b/i, label: 'Film-coated' },
  { pattern: /\b(chewable)\b/i, label: 'Chewable' },
  { pattern: /\b(dispersible|orodispersible|odt)\b/i, label: 'Dispersible' },
  { pattern: /\b(immediate[- ]release|ir)\b/i, label: 'Immediate-release' },
];

/** Extracts explicit release characteristics strictly from recorded fields without inventing kinetics. */
export function extractReleaseMechanism(med: Medicine, guide?: Guide | null): string | null {
  if (med.release_mechanism?.trim()) return med.release_mechanism.trim();
  const haystack = [med.dosage_form, med.brand_name, guide?.mechanism].filter(Boolean).join(' ');
  if (!haystack) return null;
  for (const { pattern, label } of RELEASE_PATTERNS) {
    if (pattern.test(haystack)) return label;
  }
  return null;
}

function normForDiff(value: string | null): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function rowDiffers(values: (string | null)[]): boolean {
  const nonEmpty = values.map(normForDiff);
  if (nonEmpty.length < 2) return false;
  return new Set(nonEmpty).size > 1;
}

function formatVerificationLabel(med: Medicine, guide: Guide | null | undefined, lang: 'en' | 'bn'): {
  label: string;
  state: 'pharmacist_reviewed' | 'source_listed' | 'unverified' | 'missing';
} {
  const gMeta = guideVerificationMeta(guide);
  if (guide) {
    if (gMeta.state === 'pharmacist_reviewed') {
      return {
        state: 'pharmacist_reviewed',
        label: lang === 'bn'
          ? `ফার্মাসিস্ট-পর্যালোচিত${guide.reviewed_at ? ` (${guide.reviewed_at})` : ''}`
          : `Pharmacist-reviewed${guide.reviewed_at ? ` (${guide.reviewed_at})` : ''}`,
      };
    }
    if (gMeta.state === 'source_listed') {
      return {
        state: 'source_listed',
        label: lang === 'bn' ? 'উৎস-তালিকাভুক্ত (পর্যালোচিত নয়)' : 'Source-listed (not pharmacist-reviewed)',
      };
    }
    return { state: 'unverified', label: lang === 'bn' ? 'অযাচাইকৃত' : 'Unverified' };
  }

  if (med.verification === 'verified' && med.verified_at && med.source_id) {
    return {
      state: 'pharmacist_reviewed',
      label: lang === 'bn' ? 'ফার্মাসিস্ট-পর্যালোচিত' : 'Pharmacist-reviewed',
    };
  }
  if (med.verification === 'source_listed') {
    return {
      state: 'source_listed',
      label: lang === 'bn' ? 'উৎস-তালিকাভুক্ত' : 'Source-listed',
    };
  }
  return { state: 'unverified', label: lang === 'bn' ? 'অযাচাইকৃত' : 'Unverified' };
}

function resolveSourcesValue(med: Medicine, guide: Guide | null | undefined, sourcesById: Record<string, Source>): string | null {
  const parts: string[] = [];
  const medSrc = med.source_id ? sourcesById[med.source_id]?.name : null;
  if (medSrc) parts.push(medSrc);
  if (med.source_ref?.trim()) parts.push(med.source_ref.trim());
  const guideSrc = guide?.source_id ? sourcesById[guide.source_id]?.name : null;
  if (guideSrc && !parts.includes(guideSrc)) parts.push(`Guide: ${guideSrc}`);
  if (guide?.source_ref) {
    const parsed = parseSectionSources(guide.source_ref);
    if (parsed.globalRef && !parts.includes(parsed.globalRef)) parts.push(parsed.globalRef);
  }
  return parts.length ? parts.join(' | ') : null;
}

export function buildComparisonRows(
  meds: Medicine[],
  ingredientsByMed: Record<string, Ingredient[]>,
  guidesByMed: Record<string, Guide | undefined>,
  sourcesById: Record<string, Source>,
  lang: 'en' | 'bn' = 'en',
): ComparisonRow[] {
  const isBn = lang === 'bn';

  const makeRow = (
    key: ComparisonRowKey,
    enLabel: string,
    bnLabel: string,
    values: (string | null)[],
    verificationStates?: ComparisonRow['verificationStates'],
  ): ComparisonRow => ({
    key,
    label: isBn ? bnLabel : enLabel,
    values,
    differs: rowDiffers(values),
    verificationStates,
  });

  const verificationEntries = meds.map((m) => formatVerificationLabel(m, guidesByMed[m.id], lang));

  return [
    makeRow(
      'brand',
      'Brand name',
      'ব্র্যান্ড নাম',
      meds.map((m) => (m.brand_name_bn ? `${m.brand_name} (${m.brand_name_bn})` : m.brand_name)),
    ),
    makeRow(
      'generic',
      'Generic name',
      'জেনেরিক নাম',
      meds.map((m) => (m.generic_name_bn ? `${m.generic_name} (${m.generic_name_bn})` : m.generic_name)),
    ),
    makeRow(
      'ingredients',
      'Active ingredients',
      'সক্রিয় উপাদান',
      meds.map((m) => {
        const list = ingredientsByMed[m.id] ?? [];
        return list.length
          ? list.map((i) => `${i.ingredient_name}${i.strength ? ` (${i.strength})` : ''}`).join(', ')
          : null;
      }),
    ),
    makeRow('strength', 'Strength', 'মাত্রা', meds.map((m) => m.strength?.trim() || null)),
    makeRow('dosage_form', 'Dosage form', 'ডোজের ধরন', meds.map((m) => m.dosage_form?.trim() || null)),
    makeRow(
      'release_mechanism',
      'Release mechanism',
      'রিলিজ ধরন',
      meds.map((m) => extractReleaseMechanism(m, guidesByMed[m.id])),
    ),
    makeRow('manufacturer', 'Manufacturer', 'প্রস্তুতকারক', meds.map((m) => m.manufacturer?.trim() || null)),
    makeRow(
      'price',
      'Verified price',
      'যাচাইকৃত মূল্য',
      meds.map((m) => (m.price_bdt != null && m.price_bdt > 0 ? `৳${Number(m.price_bdt).toFixed(2)}` : null)),
    ),
    makeRow('uses', 'Approved uses', 'অনুমোদিত ব্যবহার', meds.map((m) => guidesByMed[m.id]?.uses?.trim() || null)),
    makeRow(
      'side_effects',
      'Common side effects',
      'সাধারণ পার্শ্বপ্রতিক্রিয়া',
      meds.map((m) => guidesByMed[m.id]?.side_effects?.trim() || null),
    ),
    makeRow(
      'warnings',
      'Important warnings',
      'গুরুত্বপূর্ণ সতর্কতা',
      meds.map((m) => {
        const parsed = parseWarningsBlock(guidesByMed[m.id]?.warnings);
        const parts = [parsed.seriousAdverseEffects, parsed.precautions].filter(Boolean);
        return parts.length ? parts.join(' — ') : null;
      }),
    ),
    makeRow(
      'contraindications',
      'Contraindications',
      'কখন ব্যবহার নিষেধ',
      meds.map((m) => guidesByMed[m.id]?.contraindications?.trim() || null),
    ),
    makeRow(
      'sources',
      'Source references',
      'তথ্যসূত্র',
      meds.map((m) => resolveSourcesValue(m, guidesByMed[m.id], sourcesById)),
    ),
    makeRow(
      'verification',
      'Verification status',
      'যাচাইকরণ অবস্থা',
      verificationEntries.map((v) => v.label),
      verificationEntries.map((v) => v.state),
    ),
  ];
}

export function analyzeComparisonDifferences(meds: Medicine[], rows: ComparisonRow[]) {
  const differingRows = rows.filter((r) => r.differs);
  const generics = new Set(meds.map((m) => m.normalized_generic).filter(Boolean));
  return {
    totalRows: rows.length,
    differingCount: differingRows.length,
    differingKeys: differingRows.map((r) => r.key),
    allSameGeneric: meds.length >= 2 && generics.size === 1,
    missingClinicalCount: rows.filter(
      (r) =>
        (r.key === 'uses' || r.key === 'side_effects' || r.key === 'warnings' || r.key === 'contraindications') &&
        r.values.some((v) => v === null),
    ).length,
  };
}

export function formatComparisonExport(meds: Medicine[], rows: ComparisonRow[], lang: 'en' | 'bn' = 'en'): string {
  const isBn = lang === 'bn';
  const lines = [
    isBn ? 'MedicineKhoj MediCompare তুলনামূলক রিপোর্ট' : 'MedicineKhoj MediCompare Comparison Report',
    `Generated: ${new Date().toISOString()}`,
    `Products: ${meds.map((m) => `${m.brand_name} (${m.strength})`).join(' | ')}`,
    '',
    isBn
      ? 'সতর্কতা: একই জেনেরিক থাকলেও ভিন্ন ব্র্যান্ড/ডোজ ফর্ম সরাসরি বিকল্প হিসেবে বিবেচ্য নয়। পরিবর্তনের আগে ফার্মাসিস্ট বা চিকিৎসকের পরামর্শ নিন।'
      : 'Caution: Sharing a generic name does not make different products or formulations automatically interchangeable. Always consult a pharmacist or doctor before switching.',
    '',
  ];
  for (const row of rows) {
    lines.push(`[${row.label}]${row.differs ? (isBn ? ' *ভিন্নতা*' : ' *Differs*') : ''}`);
    meds.forEach((m, idx) => {
      lines.push(`  - ${m.brand_name}: ${row.values[idx] ?? (isBn ? 'তথ্য উপলব্ধ নয়' : 'Not available')}`);
    });
  }
  return lines.join('\n');
}
