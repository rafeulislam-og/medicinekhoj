/** MediSafe logic. Only source-backed, verified interactions are ever reported. */
export interface IngredientRef {
  medicine_id: string;
  normalized_name: string;
  ingredient_name: string;
}

export type EvidenceLevel = 'confirmed' | 'potential' | 'incomplete';

export interface InteractionRow {
  id: string;
  ingredient_a: string;
  ingredient_b: string;
  severity: string;
  description: string;
  description_bn?: string | null;
  evidence_level?: EvidenceLevel | null;
  source_id: string | null;
  source_ref?: string | null;
  verified: boolean;
  reviewed_at?: string | null;
  reviewed_by?: string | null;
}

export interface InteractionHit {
  row: InteractionRow;
  medicineA: string;
  medicineB: string;
  evidenceLevel: EvidenceLevel;
}

export interface ExternalWatchout {
  row: InteractionRow;
  medicineId: string;
  matchedIngredient: string;
  otherIngredient: string;
  evidenceLevel: EvidenceLevel;
}

export interface TherapeuticOverlap {
  id: string;
  className: string;
  classNameBn: string;
  ingredients: [string, string];
  medicineIds: [string, string];
  description: string;
  descriptionBn: string;
  sourceRef: string;
}

export interface UnlistedInteractionHit {
  row: InteractionRow;
  medicineId: string;
  unlistedName: string;
  matchedIngredient: string;
  evidenceLevel: EvidenceLevel;
}

const VALID_SEVERITIES = new Set(['major', 'moderate', 'minor', 'contraindicated']);

export function duplicateIngredients(items: IngredientRef[]) {
  const map = new Map<string, { name: string; medicineIds: Set<string> }>();
  for (const i of items) {
    const e = map.get(i.normalized_name) ?? { name: i.ingredient_name, medicineIds: new Set() };
    e.medicineIds.add(i.medicine_id);
    map.set(i.normalized_name, e);
  }
  return [...map.entries()]
    .filter(([, v]) => v.medicineIds.size > 1)
    .map(([key, v]) => ({ ingredient: key, name: v.name, medicineIds: [...v.medicineIds] }));
}

export function pairKey(a: string, b: string) {
  return a < b ? ([a, b] as const) : ([b, a] as const);
}

export function normalizeEvidenceLevel(row: InteractionRow): EvidenceLevel {
  if (row.evidence_level === 'potential' || row.evidence_level === 'incomplete') {
    return row.evidence_level;
  }
  return 'confirmed';
}

export function interactionSeverityLabel(row: InteractionRow): string | null {
  if (!row.verified || !row.source_id) return null;
  const sev = row.severity?.trim().toLowerCase();
  return sev && VALID_SEVERITIES.has(sev) ? sev : null;
}

/**
 * Returns source-backed interactions between ingredients of *different* selected medicines,
 * partitioned into confirmed vs. potential/incomplete evidence.
 * Unverified or unsourced rows are strictly excluded; similarity heuristics are never used.
 */
export function findCategorizedInteractions(items: IngredientRef[], rows: InteractionRow[]) {
  const trusted = new Map(
    rows.filter((r) => r.verified && r.source_id).map((r) => [`${r.ingredient_a}|${r.ingredient_b}`, r]),
  );
  const all: InteractionHit[] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (items[i].medicine_id === items[j].medicine_id || items[i].normalized_name === items[j].normalized_name) continue;
      const [a, b] = pairKey(items[i].normalized_name, items[j].normalized_name);
      const row = trusted.get(`${a}|${b}`);
      if (row && !all.some((h) => h.row.id === row.id)) {
        all.push({
          row,
          medicineA: items[i].medicine_id,
          medicineB: items[j].medicine_id,
          evidenceLevel: normalizeEvidenceLevel(row),
        });
      }
    }
  }
  return {
    all,
    confirmed: all.filter((h) => h.evidenceLevel === 'confirmed'),
    potential: all.filter((h) => h.evidenceLevel !== 'confirmed'),
  };
}

/** Returns verified interactions between ingredients of *different* medicines. Unverified/unsourced rows are dropped. */
export function findInteractions(items: IngredientRef[], rows: InteractionRow[]) {
  return findCategorizedInteractions(items, rows).all.map(({ row, medicineA, medicineB }) => ({
    row,
    medicineA,
    medicineB,
  }));
}

/**
 * Reference watch-outs for individual ingredients against verified database rows involving substances
 * not already co-selected (useful when inspecting a single medicine or partial list).
 */
export function findExternalWatchouts(items: IngredientRef[], rows: InteractionRow[]): ExternalWatchout[] {
  const selectedNorms = new Set(items.map((i) => i.normalized_name));
  const trusted = rows.filter((r) => r.verified && Boolean(r.source_id));
  const out: ExternalWatchout[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    for (const row of trusted) {
      let other: string | null = null;
      if (row.ingredient_a === item.normalized_name) other = row.ingredient_b;
      else if (row.ingredient_b === item.normalized_name) other = row.ingredient_a;
      if (!other || selectedNorms.has(other)) continue;
      const dedupeKey = `${item.medicine_id}|${row.id}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push({
        row,
        medicineId: item.medicine_id,
        matchedIngredient: item.normalized_name,
        otherIngredient: other,
        evidenceLevel: normalizeEvidenceLevel(row),
      });
    }
  }
  return out;
}

/** Number of distinct ingredient pairs we have verified data for vs. total pairs — shown so "no result" is never read as "safe". */
export function coverage(items: IngredientRef[], rows: InteractionRow[]) {
  const names = [...new Set(items.map((i) => i.normalized_name))];
  const total = (names.length * (names.length - 1)) / 2;
  const known = new Set(rows.filter((r) => r.verified && r.source_id).map((r) => `${r.ingredient_a}|${r.ingredient_b}`));
  let covered = 0;
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      if (known.has(pairKey(names[i], names[j]).join('|'))) covered++;
    }
  }
  return { total, covered };
}

export function buildSafetySummaryText(opts: {
  medicineNames: string[];
  unknownMedicines: string[];
  duplicateCount: number;
  confirmedCount: number;
  potentialCount: number;
  coverageCovered: number;
  coverageTotal: number;
  lang: 'en' | 'bn';
}): string {
  const isBn = opts.lang === 'bn';
  const lines = [
    isBn ? 'MedicineKhoj MediSafe নিরাপত্তা পরীক্ষা রিপোর্ট' : 'MedicineKhoj MediSafe Safety Check Report',
    `Date: ${new Date().toISOString()}`,
    `${isBn ? 'নির্বাচিত ওষুধ' : 'Selected medicines'}: ${opts.medicineNames.join(', ') || 'None'}`,
  ];
  if (opts.unknownMedicines.length) {
    lines.push(`${isBn ? 'তালিকাভুক্ত নয় এমন ওষুধ (যাচাই করা যায়নি)' : 'Unlisted medicines (could not be checked)'}: ${opts.unknownMedicines.join(', ')}`);
  }
  lines.push(
    `${isBn ? 'ডুপ্লিকেট সক্রিয় উপাদান' : 'Duplicate active ingredients'}: ${opts.duplicateCount}`,
    `${isBn ? 'নিশ্চিত মিথস্ক্রিয়া' : 'Confirmed interactions'}: ${opts.confirmedCount}`,
    `${isBn ? 'সম্ভাব্য/অসম্পূর্ণ প্রমাণ' : 'Potential / incomplete evidence'}: ${opts.potentialCount}`,
    `${isBn ? 'ডাটাবেস কভারেজ' : 'Database pair coverage'}: ${opts.coverageCovered}/${opts.coverageTotal}`,
    '',
    isBn
      ? 'সতর্কতা: তথ্যভান্ডার অসম্পূর্ণ; কোনো মিথস্ক্রিয়া না পাওয়া মানেই একসাথে খাওয়া নিরাপদ নয়। কোনো ওষুধ পরিবর্তনের আগে ফার্মাসিস্ট বা চিকিৎসকের পরামর্শ নিন।'
      : 'Notice: Interaction dataset is incomplete; absence of a listed interaction never establishes safety. Consult a licensed pharmacist or doctor before starting, stopping, or changing any medicine.',
  );
  return lines.join('\n');
}

const SAME_CLASS_GROUPS: readonly {
  id: string;
  className: string;
  classNameBn: string;
  members: string[];
  description: string;
  descriptionBn: string;
  sourceRef: string;
}[] = [
  {
    id: 'class-ppi',
    className: 'Proton pump inhibitors (PPIs)',
    classNameBn: 'প্রোটন পাম্প ইনহিবিটর (PPI) শ্রেণির দ্বৈত ব্যবহার',
    members: ['omeprazole', 'esomeprazole', 'pantoprazole'],
    description:
      'Both selected medicines contain proton pump inhibitors (same acid-suppressing drug class). Concurrent use generally duplicates therapy without added clinical benefit and may compound long-term PPI risks; verify with your prescriber.',
    descriptionBn:
      'নির্বাচিত দুটি ওষুধে একই পিপিআই শ্রেণির উপাদান রয়েছে। সাধারণত একসাথে দুটি পিপিআই খাওয়ার প্রয়োজন হয় না; চিকিৎসকের সাথে যাচাই করুন।',
    sourceRef: 'NLM MedlinePlus & FDA DailyMed PPI Labeling',
  },
  {
    id: 'class-antihistamine-2gen',
    className: 'Second-generation H1 antihistamines',
    classNameBn: 'দ্বিতীয়-প্রজন্মের অ্যান্টিহিস্টামিন শ্রেণির দ্বৈত ব্যবহার',
    members: ['cetirizine dihydrochloride', 'fexofenadine hydrochloride'],
    description:
      'Both selected medicines belong to the second-generation oral H1 antihistamine class. Combining multiple systemic H1 antihistamines without physician direction may increase sedation, dry mouth, or dizziness without added allergy relief.',
    descriptionBn:
      'নির্বাচিত দুটি ওষুধই অ্যান্টিহিস্টামিন শ্রেণির। চিকিৎসকের পরামর্শ ছাড়া একসাথে নিলে ঝিমুনি বা মুখ শুকানোর ঝুঁকি বাড়তে পারে।',
    sourceRef: 'NLM MedlinePlus Antihistamine Reference',
  },
];

/** Detects evidence-based same-class therapeutic overlaps (distinct ingredients within the same clinical class). */
export function findTherapeuticOverlaps(items: IngredientRef[]): TherapeuticOverlap[] {
  const out: TherapeuticOverlap[] = [];
  const seen = new Set<string>();
  for (const grp of SAME_CLASS_GROUPS) {
    const memberSet = new Set(grp.members);
    const matching = items.filter((i) => memberSet.has(i.normalized_name));
    for (let i = 0; i < matching.length; i++) {
      for (let j = i + 1; j < matching.length; j++) {
        if (matching[i].medicine_id === matching[j].medicine_id) continue;
        if (matching[i].normalized_name === matching[j].normalized_name) continue;
        const [a, b] = pairKey(matching[i].normalized_name, matching[j].normalized_name);
        const key = `${grp.id}|${a}|${b}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          id: key,
          className: grp.className,
          classNameBn: grp.classNameBn,
          ingredients: [matching[i].ingredient_name, matching[j].ingredient_name],
          medicineIds: [matching[i].medicine_id, matching[j].medicine_id],
          description: grp.description,
          descriptionBn: grp.descriptionBn,
          sourceRef: grp.sourceRef,
        });
      }
    }
  }
  return out;
}

/**
 * Matches user-entered unlisted substance/medicine names strictly by exact normalized ingredient equality
 * against verified DB interaction rows (never guesses via partial/fuzzy matching).
 */
export function findUnlistedIngredientHits(
  items: IngredientRef[],
  unknownNames: string[],
  rows: InteractionRow[],
): UnlistedInteractionHit[] {
  const trusted = rows.filter((r) => r.verified && Boolean(r.source_id));
  const out: UnlistedInteractionHit[] = [];
  const seen = new Set<string>();

  for (const rawUnknown of unknownNames) {
    const normUnknown = rawUnknown.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!normUnknown) continue;
    for (const item of items) {
      if (item.normalized_name === normUnknown) continue;
      const [a, b] = pairKey(item.normalized_name, normUnknown);
      for (const row of trusted) {
        if (row.ingredient_a === a && row.ingredient_b === b) {
          const dedupeKey = `${row.id}|${item.medicine_id}|${normUnknown}`;
          if (seen.has(dedupeKey)) continue;
          seen.add(dedupeKey);
          out.push({
            row,
            medicineId: item.medicine_id,
            unlistedName: rawUnknown.trim(),
            matchedIngredient: item.normalized_name,
            evidenceLevel: normalizeEvidenceLevel(row),
          });
        }
      }
    }
  }
  return out;
}
