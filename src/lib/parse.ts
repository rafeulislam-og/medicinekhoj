/** Text normalisation + OCR package signal extraction + catalogue matching. Pure functions (unit tested). */

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export const bnToEnDigits = (s: string) => s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));

const NOISE = /\b(tablets?|tab|capsules?|cap|syrup|susp(ension)?|injection|inj|drops?|cream|ointment|gel|oral\s+powder|ip|bp|usp)\b/gi;

const OCR_BN_ALIAS_MAP: readonly [string, string][] = [
  ['প্যারাসিটামল', 'paracetamol'],
  ['ক্যাফেইন', 'caffeine'],
  ['ওমিপ্রাজল', 'omeprazole'],
  ['ইসোমিপ্রাজল', 'esomeprazole'],
  ['প্যান্টোপ্রাজল', 'pantoprazole'],
  ['মন্টিলুকাস্ট', 'montelukast'],
  ['ফেক্সোফেনাডিন', 'fexofenadine hydrochloride'],
  ['সেটিরিজিন', 'cetirizine dihydrochloride'],
  ['অ্যাজিথ্রোমাইসিন', 'azithromycin'],
  ['এজিথ্রোমাইসিন', 'azithromycin'],
  ['মেটফরমিন', 'metformin hydrochloride'],
  ['অ্যামলোডিপিন', 'amlodipine'],
  ['এমলোডিপিন', 'amlodipine'],
  ['ওলমেসার্টান', 'olmesartan medoxomil'],
  ['ওরাল রিহাইড্রেশন সল্ট', 'oral rehydration salts'],
  ['ওরস্যালাইন', 'orsaline'],
  ['নাপা এক্সট্রা', 'napa extra'],
  ['নাপা', 'napa'],
  ['এইস', 'ace'],
  ['সেকলো', 'seclo'],
  ['সার্জেল', 'sergel'],
  ['প্যানটোনিক্স', 'pantonix'],
  ['মোনাস', 'monas'],
  ['ফেক্সো', 'fexo'],
  ['জিম্যাক্স', 'zimax'],
  ['কমেট', 'comet'],
  ['অ্যামডোক্যাল', 'amdocal'],
  ['বিজোরান', 'bizoran'],
  ['ম্যাক্সপ্রো', 'maxpro'],
  ['অ্যালাট্রল', 'alatrol'],
  ['স্কয়ার', 'square'],
  ['বেক্সিমকো', 'beximco'],
  ['ইনসেপ্টা', 'incepta'],
  ['রেনাটা', 'renata'],
  ['হেলথকেয়ার', 'healthcare'],
  ['একমি', 'acme'],
];

/** Repairs common OCR character confusions on mixed letter/digit words (leaves pure numbers untouched). */
export function repairOcrConfusables(token: string): string {
  if (!/[a-z]/i.test(token)) return token;
  return token
    .toLowerCase()
    .replace(/\|/g, 'l')
    .replace(/0/g, 'o')
    .replace(/1/g, 'l')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/8/g, 'b')
    .replace(/rn/g, 'm')
    .replace(/vv/g, 'w');
}

/** Expands recognized Bangla package terms and international generic synonyms (e.g. acetaminophen -> paracetamol). */
export function expandOcrAliases(text: string): string {
  let out = bnToEnDigits(text)
    .replace(/\bacetaminophen\b/gi, 'paracetamol')
    .replace(/\bors\b/gi, 'oral rehydration salts');
  for (const [bn, en] of OCR_BN_ALIAS_MAP) {
    if (out.includes(bn)) out = out.split(bn).join(` ${en} `);
  }
  return out;
}

export function normalize(s: string): string {
  return bnToEnDigits(s)
    .toLowerCase()
    .normalize('NFKC')
    .replace(/মি\.?গ্রা\.?/g, ' mg ')
    .replace(/মিলি/g, ' ml ')
    .replace(NOISE, ' ')
    .replace(/[^\p{L}\p{N}+ ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const UNITS = ['mg', 'mcg', 'µg', 'g', 'ml', 'iu', '%'];
export interface Strength {
  value: number;
  unit: string;
  text: string;
}

export function extractStrengths(text: string): Strength[] {
  const out: Strength[] = [];
  const cleaned = bnToEnDigits(text)
    .replace(/মি\.?গ্রা\.?/g, 'mg')
    .replace(/মিলি/g, 'ml')
    .replace(/গ্রাম/g, 'g');
  const re = /(\d+(?:\.\d+)?)\s*(mg|mcg|µg|ug|g|ml|iu|%)(?![a-z])/gi;
  for (const m of cleaned.matchAll(re)) {
    const unit = m[2].toLowerCase() === 'ug' ? 'mcg' : m[2].toLowerCase();
    const v = Number(m[1]);
    if (validateStrength(v, unit)) out.push({ value: v, unit, text: `${v} ${unit}` });
  }
  return out.filter((s, i, a) => a.findIndex((x) => x.text === s.text) === i);
}

export function validateStrength(value: number, unit: string): boolean {
  return Number.isFinite(value) && value > 0 && value <= 100000 && UNITS.includes(unit.toLowerCase());
}

/** Validates "500 mg", "500mg", "500 mg + 150 mg", "5 mg/5 ml", or empty. */
export function isValidStrengthText(s: string): boolean {
  const t = s.trim();
  if (!t) return true;
  return t
    .split(/\s*[+/]\s*/)
    .every((part) => /^\d+(\.\d+)?\s*(mg|mcg|µg|g|ml|iu|%)?$/i.test(part.trim()) && part.trim().length > 0);
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

export const similarity = (a: string, b: string) => (a || b ? 1 - levenshtein(a, b) / Math.max(a.length, b.length) : 0);

/** Best similarity of `needle` (may be multi-word) against windows of OCR tokens. */
function bestWindowSim(needle: string, tokens: string[]): number {
  if (!needle || !tokens.length) return 0;
  const n = needle.split(' ').length;
  if (tokens.length < n) return similarity(needle, tokens.join(' '));
  let best = 0;
  for (let i = 0; i + n <= tokens.length; i++) {
    best = Math.max(best, similarity(needle, tokens.slice(i, i + n).join(' ')));
  }
  return best;
}

export interface CatalogueMedicine {
  id: string;
  brand_name: string;
  brand_name_bn?: string | null;
  generic_name: string;
  generic_name_bn?: string | null;
  normalized_brand: string;
  normalized_generic: string;
  strength: string;
  verification: 'unverified' | 'source_listed' | 'verified';
  dosage_form?: string;
  manufacturer?: string;
  price_bdt?: number | null;
}

export interface Match {
  medicine: CatalogueMedicine;
  score: number;
  confidence: 'high' | 'medium' | 'low';
  reasons: string[];
}

const KNOWN_BD_MANUFACTURERS = [
  'Square Pharmaceuticals',
  'Beximco Pharmaceuticals',
  'Incepta Pharmaceuticals',
  'Healthcare Pharmaceuticals',
  'Renata',
  'The ACME Laboratories',
  'ACME Laboratories',
  'SMC Enterprise',
  'Aristopharma',
  'Eskayef Pharmaceuticals',
  'SK+F',
  'Opsonin Pharma',
  'Drug International',
  'Radiant Pharmaceuticals',
  'Popular Pharmaceuticals',
  'Beacon Pharmaceuticals',
  'General Pharmaceuticals',
  'IBN SINA',
];

export interface PackageSignals {
  brandCandidate: string | null;
  genericCandidate: string | null;
  strengths: string[];
  dosageForm: string | null;
  manufacturerCandidate: string | null;
}

export function extractManufacturer(ocrText: string): string | null {
  const lower = ocrText.toLowerCase();
  for (const mfg of KNOWN_BD_MANUFACTURERS) {
    if (lower.includes(mfg.toLowerCase())) return mfg;
    const firstWord = mfg.split(' ')[0].toLowerCase();
    if (firstWord.length >= 5 && new RegExp(`\\b${firstWord}\\b`, 'i').test(ocrText)) return mfg;
  }
  const lineMatch = ocrText.match(/([A-Z][A-Za-z& .-]{2,35}\s+(?:Pharmaceuticals?|Pharma|Laboratories|Labs|Enterprise)(?:\s+(?:Ltd\.?|PLC))?)/);
  return lineMatch ? lineMatch[1].trim() : null;
}

export function extractDosageForm(ocrText: string): string | null {
  const m = ocrText.match(/\b(oral\s+powder|tablets?|tab\.?|capsules?|cap\.?|suspension|susp\.?|syrup|injection|drops?|cream|gel)\b/i);
  if (!m) {
    if (ocrText.includes('ট্যাবলেট')) return 'Tablet';
    if (ocrText.includes('ক্যাপসুল')) return 'Capsule';
    if (ocrText.includes('সাসপেনশন')) return 'Suspension';
    if (ocrText.includes('সিরাপ')) return 'Syrup';
    return null;
  }
  const w = m[1].toLowerCase();
  if (w.startsWith('tab')) return 'Tablet';
  if (w.startsWith('cap')) return 'Capsule';
  if (w.startsWith('susp')) return 'Suspension';
  if (w.startsWith('oral')) return 'Oral Powder';
  return w.charAt(0).toUpperCase() + w.slice(1);
}

/** Extracts candidate brand, generic, strength, dosage form, and manufacturer signals from package OCR text. */
export function extractPackageSignals(ocrText: string, matches: Match[] = []): PackageSignals {
  const strengths = extractStrengths(ocrText).map((s) => s.text);
  const dosageForm = extractDosageForm(ocrText);
  const manufacturerCandidate = extractManufacturer(ocrText);

  const lines = ocrText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2 && !/^(manufactured|mfg|dar|batch|exp|mrp|price|each\s)/i.test(l));

  const topMatch = matches[0] && matches[0].score >= 0.55 ? matches[0].medicine : null;
  const brandCandidate =
    topMatch && matches[0].reasons.includes('brand')
      ? topMatch.brand_name
      : lines.find((l) => /[A-Za-z\u0980-\u09FF]{3,}/.test(l) && l.length <= 40) ?? null;

  const genericCandidate =
    topMatch && matches[0].reasons.includes('generic')
      ? topMatch.generic_name
      : lines.find((l, i) => i > 0 && /(mg|ml|hcl|hydrochloride|sodium|\+)/i.test(l)) ?? (topMatch ? topMatch.generic_name : null);

  return {
    brandCandidate,
    genericCandidate,
    strengths,
    dosageForm,
    manufacturerCandidate,
  };
}

export function matchMedicines(
  ocrText: string,
  catalogue: CatalogueMedicine[],
  limit = 6,
  opts?: { ocrConfidence?: number },
): Match[] {
  const expanded = expandOcrAliases(ocrText);
  const rawTokens = normalize(ocrText).split(' ').filter(Boolean);
  const aliasTokens = normalize(expanded).split(' ').filter(Boolean);
  const repairedTokens = rawTokens.map(repairOcrConfusables);
  const repairedAliasTokens = aliasTokens.map(repairOcrConfusables);

  const tokenStreams = [rawTokens, aliasTokens, repairedTokens, repairedAliasTokens];
  const found = extractStrengths(expanded);
  const detectedMfg = extractManufacturer(expanded)?.toLowerCase() ?? '';
  const detectedForm = extractDosageForm(expanded)?.toLowerCase() ?? '';
  const rawTrim = ocrText.trim();
  const matches: Match[] = [];

  for (const m of catalogue) {
    const brandTargets = [m.normalized_brand, normalize(m.brand_name)].filter(Boolean);
    const bToken = Math.max(
      ...tokenStreams.flatMap((stream) => brandTargets.map((t) => bestWindowSim(t, stream))),
      m.brand_name_bn && rawTrim.includes(m.brand_name_bn) ? 1 : 0,
    );

    const firstGenericWord = m.normalized_generic.split(' ')[0] ?? '';
    const gToken = Math.max(
      ...tokenStreams.flatMap((stream) => [
        bestWindowSim(m.normalized_generic, stream),
        bestWindowSim(firstGenericWord, stream) * 0.92,
      ]),
      m.generic_name_bn && rawTrim.includes(m.generic_name_bn) ? 1 : 0,
    );

    const mStrengths = extractStrengths(m.strength);
    const sMatch = mStrengths.length > 0 && mStrengths.every((ms) => found.some((f) => f.text === ms.text));
    const formMatch = Boolean(detectedForm && m.dosage_form && m.dosage_form.toLowerCase() === detectedForm);
    const mfgFirst = (m.manufacturer ?? '').split(' ').find((w) => w.length >= 4 && w.toLowerCase() !== 'the')?.toLowerCase() ?? '';
    const mfgMatch = Boolean(
      mfgFirst.length >= 4 &&
        (aliasTokens.includes(mfgFirst) ||
          repairedTokens.includes(mfgFirst) ||
          (detectedMfg && detectedMfg.includes(mfgFirst))),
    );

    // Short brand names (3-5 chars, e.g. Napa, Ace, Fexo) have threshold 0.72 so 1-char OCR slips remain rankable candidates
    const brandThresh = m.normalized_brand.length <= 5 ? 0.72 : 0.76;
    const genericThresh = 0.76;
    const hasBrandHit = bToken >= brandThresh;
    const hasGenericHit = gToken >= genericThresh;

    const nameScore = Math.max(bToken * 0.65 + gToken * 0.25, gToken * 0.72, bToken * 0.78);
    const bonus = (sMatch ? 0.14 : 0) + (mfgMatch ? 0.07 : 0) + (formMatch ? 0.04 : 0);
    const rawScore = (hasBrandHit || hasGenericHit ? nameScore : nameScore * 0.45) + bonus;
    const score = Math.min(1, rawScore);
    if (score < 0.35 || (!hasBrandHit && !hasGenericHit && !sMatch)) continue;

    // Require either a strong name signal (>=0.72) or multi-signal corroboration so random non-medicine noise isn't ranked
    if (!hasBrandHit && !hasGenericHit && !(score >= 0.45 && (sMatch || mfgMatch))) continue;

    const reasons: string[] = [];
    if (hasBrandHit) reasons.push('brand');
    if (hasGenericHit) reasons.push('generic');
    if (sMatch) reasons.push('strength');
    if (mfgMatch) reasons.push('manufacturer');
    if (formMatch) reasons.push('form');

    let confidence: Match['confidence'] = score >= 0.8 ? 'high' : score >= 0.55 ? 'medium' : 'low';
    if (opts?.ocrConfidence != null && opts.ocrConfidence < 50 && confidence === 'high') {
      confidence = 'medium';
    }

    matches.push({
      medicine: m,
      score,
      confidence,
      reasons,
    });
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, limit);
}
