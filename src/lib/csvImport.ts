/** CSV parsing + DGDA-compatible medicine import validation, normalization, dedupe & coverage reporting. */
import { bnToEnDigits, isValidStrengthText, normalize } from './parse';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

export const MEDICINE_COLUMNS = [
  'brand_name',
  'brand_name_bn',
  'generic_name',
  'generic_name_bn',
  'strength',
  'dosage_form',
  'manufacturer',
  'price_bdt',
  'dgda_reg_no',
  'ingredients',
  'source_ref',
] as const;

/** Maps official DGDA / BD-Core FHIR / common spreadsheet column headers to canonical column names. */
const HEADER_ALIASES: Record<string, string> = {
  brand: 'brand_name',
  'trade name': 'brand_name',
  tradename: 'brand_name',
  brand_name_bn: 'brand_name_bn',
  'bangla brand': 'brand_name_bn',
  generic: 'generic_name',
  'generic name': 'generic_name',
  genericname: 'generic_name',
  generic_name_bn: 'generic_name_bn',
  'bangla generic': 'generic_name_bn',
  'strength/concentration': 'strength',
  concentration: 'strength',
  form: 'dosage_form',
  'dosage form': 'dosage_form',
  'dosage description': 'dosage_form',
  company: 'manufacturer',
  'company name': 'manufacturer',
  'manufacturer name': 'manufacturer',
  mrp: 'price_bdt',
  price: 'price_bdt',
  'unit price': 'price_bdt',
  dar: 'dgda_reg_no',
  'dar no': 'dgda_reg_no',
  'dar number': 'dgda_reg_no',
  'registration no': 'dgda_reg_no',
  fhir_code: 'source_ref',
};

const FORM_MAP: Record<string, string> = {
  tab: 'Tablet',
  'tab.': 'Tablet',
  tablet: 'Tablet',
  tablets: 'Tablet',
  cap: 'Capsule',
  'cap.': 'Capsule',
  capsule: 'Capsule',
  capsules: 'Capsule',
  susp: 'Suspension',
  'susp.': 'Suspension',
  suspension: 'Suspension',
  syr: 'Syrup',
  syrup: 'Syrup',
  inj: 'Injection',
  'inj.': 'Injection',
  injection: 'Injection',
  'oral powder': 'Oral Powder',
  ors: 'Oral Powder',
};

export function normalizeDosageForm(raw: string): string {
  const t = raw.trim().replace(/\s+/g, ' ');
  if (!t) return '';
  return FORM_MAP[t.toLowerCase()] ?? t;
}

export function normalizeStrengthText(raw: string): string {
  const s = bnToEnDigits(raw)
    .replace(/মি\.?গ্রা\.?/g, 'mg')
    .replace(/মিলি/g, 'ml')
    .trim();
  if (!s) return '';
  return s
    .replace(/(\d+(?:\.\d+)?)\s*(mg|mcg|µg|ug|g|ml|iu|%)/gi, (_m, n, u) => `${n} ${u.toLowerCase() === 'ug' ? 'mcg' : u.toLowerCase()}`)
    .replace(/\s*\+\s*/g, ' + ')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ImportRow {
  line: number;
  brand_name: string;
  brand_name_bn: string | null;
  generic_name: string;
  generic_name_bn: string | null;
  strength: string;
  dosage_form: string;
  manufacturer: string;
  price_bdt: number | null;
  dgda_reg_no: string | null;
  source_ref: string | null;
  normalized_brand: string;
  normalized_generic: string;
  ingredients: { ingredient_name: string; normalized_name: string; strength: string }[];
}
export interface ImportError { line: number; field: string; message: string }
export interface ImportResult { valid: ImportRow[]; errors: ImportError[]; duplicates: ImportError[]; total: number }

export const dedupeKey = (r: { normalized_brand: string; strength: string; dosage_form: string; manufacturer: string }) =>
  [r.normalized_brand, r.strength.toLowerCase().replace(/\s+/g, ''), r.dosage_form.toLowerCase().trim(), r.manufacturer.toLowerCase().trim()].join('|');

/** "paracetamol 500 mg; caffeine 65 mg" -> ingredient list. Falls back to splitting generic_name + strength on '+'. */
export function parseIngredients(ingredients: string, generic: string, rowStrength = '') {
  if (ingredients.trim()) {
    return ingredients
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((p) => {
        const m = p.match(/^(.*?)(\d+(?:\.\d+)?\s*(?:mg|mcg|µg|g|ml|iu|%).*)?$/i);
        const name = (m?.[1] || p).trim();
        return { ingredient_name: name, normalized_name: normalize(name), strength: normalizeStrengthText(m?.[2] || '') };
      })
      .filter((i) => i.normalized_name);
  }
  const gens = generic.split('+').map((s) => s.trim()).filter(Boolean);
  const strs = rowStrength.split('+').map((s) => s.trim());
  return gens
    .map((name, idx) => ({
      ingredient_name: name,
      normalized_name: normalize(name),
      strength: gens.length === strs.length ? normalizeStrengthText(strs[idx] ?? '') : gens.length === 1 ? normalizeStrengthText(rowStrength) : '',
    }))
    .filter((i) => i.normalized_name);
}

export function validateImport(csv: string, existingKeys: Set<string> = new Set()): ImportResult {
  const rows = parseCsv(csv);
  const result: ImportResult = { valid: [], errors: [], duplicates: [], total: Math.max(0, rows.length - 1) };
  if (rows.length === 0) {
    result.errors.push({ line: 1, field: 'file', message: 'File is empty' });
    return result;
  }
  const header = rows[0].map((h) => {
    const clean = h.trim().toLowerCase();
    return HEADER_ALIASES[clean] ?? clean;
  });
  const missing = ['brand_name', 'generic_name'].filter((h) => !header.includes(h));
  if (missing.length) {
    result.errors.push({ line: 1, field: missing.join(','), message: `Missing required column(s): ${missing.join(', ')}` });
    return result;
  }
  const idx = (n: string) => header.indexOf(n);
  const get = (r: string[], n: string) => (idx(n) >= 0 ? (r[idx(n)] ?? '').trim() : '');
  const seen = new Set(existingKeys);

  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const brand = get(r, 'brand_name');
    const generic = get(r, 'generic_name');
    const rawStrength = get(r, 'strength');
    const strength = normalizeStrengthText(rawStrength);
    const dosageForm = normalizeDosageForm(get(r, 'dosage_form'));
    const priceRaw = get(r, 'price_bdt');
    const dar = get(r, 'dgda_reg_no');
    const errs: ImportError[] = [];

    if (!brand) errs.push({ line, field: 'brand_name', message: 'Brand name is required' });
    if (!generic) errs.push({ line, field: 'generic_name', message: 'Generic name is required' });
    if (!isValidStrengthText(strength)) errs.push({ line, field: 'strength', message: `Invalid strength "${rawStrength}"` });
    if (dar && !/^[A-Za-z0-9][A-Za-z0-9 ./-]{2,40}$/.test(dar)) {
      errs.push({ line, field: 'dgda_reg_no', message: `Invalid DAR registration number "${dar}"` });
    }

    let price: number | null = null;
    if (priceRaw) {
      price = Number(bnToEnDigits(priceRaw).replace(/[^\d.-]/g, ''));
      if (!Number.isFinite(price) || price < 0 || !/\d/.test(bnToEnDigits(priceRaw))) {
        errs.push({ line, field: 'price_bdt', message: `Invalid price "${priceRaw}"` });
      }
    }
    if (errs.length) {
      result.errors.push(...errs);
      return;
    }

    const row: ImportRow = {
      line,
      brand_name: brand,
      brand_name_bn: get(r, 'brand_name_bn') || null,
      generic_name: generic,
      generic_name_bn: get(r, 'generic_name_bn') || null,
      strength,
      dosage_form: dosageForm,
      manufacturer: get(r, 'manufacturer'),
      price_bdt: price,
      dgda_reg_no: dar || null,
      source_ref: get(r, 'source_ref') || null,
      normalized_brand: normalize(brand),
      normalized_generic: normalize(generic),
      ingredients: parseIngredients(get(r, 'ingredients'), generic, strength),
    };
    const key = dedupeKey(row);
    if (seen.has(key)) {
      result.duplicates.push({ line, field: 'brand_name', message: `Duplicate of an existing/earlier record: ${brand} ${strength}` });
      return;
    }
    seen.add(key);
    result.valid.push(row);
  });
  return result;
}

export function errorsToCsv(errors: ImportError[]): string {
  const esc = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;
  return ['line,field,message', ...errors.map((e) => [e.line, e.field, e.message].map(esc).join(','))].join('\n');
}

export interface CoverageStats {
  totalMedicines: number;
  distinctGenerics: number;
  distinctManufacturers: number;
  verifiedCount: number;
  sourceListedCount: number;
  unverifiedCount: number;
  withStrength: number;
  withDosageForm: number;
  withManufacturer: number;
  withDarNo: number;
  withBanglaName: number;
  withPrice: number;
  withIngredients: number;
  withClinicalGuide: number;
  withReviewedGuide: number;
}

export function computeCoverageReport(
  medicines: {
    id: string;
    normalized_generic: string;
    manufacturer?: string;
    strength?: string;
    dosage_form?: string;
    dgda_reg_no?: string | null;
    brand_name_bn?: string | null;
    generic_name_bn?: string | null;
    price_bdt?: number | null;
    verification: string;
  }[],
  ingredientMedicineIds: Set<string>,
  guides: { medicine_id: string; reviewed_at?: string | null; verification?: string }[],
): CoverageStats {
  const guideMap = new Map(guides.map((g) => [g.medicine_id, g]));
  return {
    totalMedicines: medicines.length,
    distinctGenerics: new Set(medicines.map((m) => m.normalized_generic).filter(Boolean)).size,
    distinctManufacturers: new Set(medicines.map((m) => (m.manufacturer ?? '').trim().toLowerCase()).filter(Boolean)).size,
    verifiedCount: medicines.filter((m) => m.verification === 'verified').length,
    sourceListedCount: medicines.filter((m) => m.verification === 'source_listed').length,
    unverifiedCount: medicines.filter((m) => m.verification === 'unverified').length,
    withStrength: medicines.filter((m) => Boolean(m.strength?.trim())).length,
    withDosageForm: medicines.filter((m) => Boolean(m.dosage_form?.trim())).length,
    withManufacturer: medicines.filter((m) => Boolean(m.manufacturer?.trim())).length,
    withDarNo: medicines.filter((m) => Boolean(m.dgda_reg_no?.trim())).length,
    withBanglaName: medicines.filter((m) => Boolean(m.brand_name_bn?.trim() || m.generic_name_bn?.trim())).length,
    withPrice: medicines.filter((m) => m.price_bdt != null).length,
    withIngredients: medicines.filter((m) => ingredientMedicineIds.has(m.id)).length,
    withClinicalGuide: medicines.filter((m) => guideMap.has(m.id)).length,
    withReviewedGuide: medicines.filter((m) => {
      const g = guideMap.get(m.id);
      return Boolean(g && (g.reviewed_at || g.verification === 'verified'));
    }).length,
  };
}

export function coverageToCsv(stats: CoverageStats): string {
  const pct = (n: number) => (stats.totalMedicines ? `${((n / stats.totalMedicines) * 100).toFixed(1)}%` : '0.0%');
  const rows: [string, number, string][] = [
    ['total_medicines', stats.totalMedicines, '100.0%'],
    ['distinct_generics', stats.distinctGenerics, ''],
    ['distinct_manufacturers', stats.distinctManufacturers, ''],
    ['status_verified', stats.verifiedCount, pct(stats.verifiedCount)],
    ['status_source_listed', stats.sourceListedCount, pct(stats.sourceListedCount)],
    ['status_unverified', stats.unverifiedCount, pct(stats.unverifiedCount)],
    ['has_strength', stats.withStrength, pct(stats.withStrength)],
    ['has_dosage_form', stats.withDosageForm, pct(stats.withDosageForm)],
    ['has_manufacturer', stats.withManufacturer, pct(stats.withManufacturer)],
    ['has_dgda_dar_no', stats.withDarNo, pct(stats.withDarNo)],
    ['has_bangla_name', stats.withBanglaName, pct(stats.withBanglaName)],
    ['has_price_bdt', stats.withPrice, pct(stats.withPrice)],
    ['has_active_ingredients', stats.withIngredients, pct(stats.withIngredients)],
    ['has_clinical_guide', stats.withClinicalGuide, pct(stats.withClinicalGuide)],
    ['has_reviewed_clinical_guide', stats.withReviewedGuide, pct(stats.withReviewedGuide)],
  ];
  return ['metric,count,share_of_catalogue', ...rows.map(([k, v, p]) => `${k},${v},${p}`)].join('\n');
}
