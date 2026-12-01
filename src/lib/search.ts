/**
 * MedicineKhoj Search Engine:
 * Supports Brand, Generic, Strength, Manufacturer, Dosage Form, reliable Bangla script/transliteration,
 * and typo-tolerant spelling variations (phonetic folding + Levenshtein token similarity).
 */
import { bnToEnDigits, levenshtein, normalize } from './parse';
import type { Medicine } from './medicines';

/** Curated, high-precision Bangla script -> normalized English clinical/brand terms for reliable bilingual lookup. */
const BN_TERM_MAP: [string, string][] = [
  ['প্যারাসিটামল', 'paracetamol'],
  ['ক্যাফেইন', 'caffeine'],
  ['ওমিপ্রাজল', 'omeprazole'],
  ['ইসোমিপ্রাজল', 'esomeprazole'],
  ['প্যান্টোপ্রাজল', 'pantoprazole'],
  ['মন্টিলুকাস্ট', 'montelukast'],
  ['ফেক্সোফেনাডিন', 'fexofenadine'],
  ['অ্যাজিথ্রোমাইসিন', 'azithromycin'],
  ['এজিথ্রোমাইসিন', 'azithromycin'],
  ['মেটফরমিন', 'metformin'],
  ['অ্যামলোডিপিন', 'amlodipine'],
  ['এমলোডিপিন', 'amlodipine'],
  ['ওলমেসার্টান', 'olmesartan'],
  ['সেটিরিজিন', 'cetirizine'],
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
  ['ট্যাবলেট', 'tablet'],
  ['ক্যাপসুল', 'capsule'],
  ['সিরাপ', 'syrup'],
  ['সাসপেনশন', 'suspension'],
  ['মিগ্রা', 'mg'],
  ['মি.গ্রা.', 'mg'],
  ['মিলি', 'ml'],
  ['গ্রাম', 'g'],
  ['স্কয়ার', 'square'],
  ['বেক্সিমকো', 'beximco'],
  ['ইনসেপ্টা', 'incepta'],
  ['হেলথকেয়ার', 'healthcare'],
  ['রেনাটা', 'renata'],
  ['একমি', 'acme'],
];

export const hasBanglaScript = (s: string) => /[\u0980-\u09FF]/.test(s);

/** Normalizes Bangla digits/units and maps known Bangla generic/brand/company words to canonical Latin equivalents alongside raw Bangla. */
export function expandBanglaQuery(raw: string): { canonical: string; rawClean: string } {
  let mapped = bnToEnDigits(raw).trim();
  for (const [bn, en] of BN_TERM_MAP) {
    if (mapped.includes(bn)) mapped = mapped.split(bn).join(` ${en} `);
  }
  const canonical = mapped
    .toLowerCase()
    .replace(/(\d+(?:\.\d+)?)\s*(mg|mcg|g|ml|iu|%)/gi, '$1 $2')
    .replace(/[^\p{L}\p{N}+.% ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const rawClean = bnToEnDigits(raw).toLowerCase().replace(/\s+/g, ' ').trim();
  return { canonical, rawClean };
}

/** Phonetic folding for common pharmaceutical spelling variations (e.g. omeprasol/omeprazole, azithromicin/azithromycin, paracetamoi/paracetamol). */
export function phoneticFold(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/ph/g, 'f')
    .replace(/z/g, 's')
    .replace(/y/g, 'i')
    .replace(/ck/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/e$/g, '');
}

const compactStrength = (s: string) => bnToEnDigits(s).toLowerCase().replace(/\s+/g, '');

function tokenSimilarity(qTok: string, targetWords: string[]): { sim: number; exact: boolean; fuzzy: boolean } {
  if (!qTok) return { sim: 0, exact: false, fuzzy: false };
  let best = 0;
  let exact = false;
  const qFold = phoneticFold(qTok);
  for (const w of targetWords) {
    if (!w) continue;
    if (w === qTok || w.startsWith(qTok)) {
      exact = true;
      best = Math.max(best, w === qTok ? 1 : 0.92);
      continue;
    }
    if (w.includes(qTok) && qTok.length >= 3) {
      exact = true;
      best = Math.max(best, 0.85);
      continue;
    }
    if (qTok.length >= 4 && w.length >= 3) {
      const dist = levenshtein(qTok, w);
      const rawSim = 1 - dist / Math.max(qTok.length, w.length);
      const wFold = phoneticFold(w);
      const foldSim = qFold && wFold ? 1 - levenshtein(qFold, wFold) / Math.max(qFold.length, wFold.length) : 0;
      best = Math.max(best, rawSim, foldSim * 0.95);
    }
  }
  return { sim: best, exact, fuzzy: !exact && best >= 0.72 };
}

export interface SearchFilters {
  dosageForm?: string;
  manufacturer?: string;
  verification?: 'verified' | 'source_listed' | 'unverified' | '';
}

export interface RankedMedicine {
  medicine: Medicine;
  score: number;
  matchedFields: ('brand' | 'generic' | 'strength' | 'manufacturer' | 'bangla' | 'fuzzy')[];
}

/** Extracts 2–4 short database prefix stems so PostgREST can retrieve typo candidates (e.g. "Azithromicin" -> "azit"). */
export function buildFetchPrefixes(query: string): string[] {
  const { canonical, rawClean } = expandBanglaQuery(query);
  const prefixes = new Set<string>();
  for (const tok of canonical.split(' ')) {
    const clean = tok.replace(/[^a-z0-9]/g, '');
    if (/^\d+$/.test(clean)) prefixes.add(clean);
    else if (clean.length >= 3) {
      prefixes.add(clean.slice(0, Math.min(4, clean.length)));
      if (clean.length >= 5) prefixes.add(clean.slice(0, 3));
    }
  }
  if (hasBanglaScript(rawClean)) {
    for (const tok of rawClean.split(' ')) {
      if (tok.length >= 2) prefixes.add(tok.slice(0, Math.min(4, tok.length)));
    }
  }
  return [...prefixes].slice(0, 6);
}

/** Scores, filters, and ranks candidate medicines across brand, generic, strength, manufacturer, Bangla names, and spelling variations. */
export function rankMedicines(
  query: string,
  candidates: Medicine[],
  filters: SearchFilters = {},
  limit = 40,
): RankedMedicine[] {
  const filtered = candidates.filter((m) => {
    if (filters.dosageForm && (m.dosage_form ?? '').toLowerCase() !== filters.dosageForm.toLowerCase()) return false;
    if (filters.manufacturer && (m.manufacturer ?? '').toLowerCase() !== filters.manufacturer.toLowerCase()) return false;
    if (filters.verification && m.verification !== filters.verification) return false;
    return true;
  });

  if (!query.trim()) {
    return filtered.slice(0, limit).map((medicine) => ({ medicine, score: 1, matchedFields: [] }));
  }

  const { canonical, rawClean } = expandBanglaQuery(query);
  const qCompact = compactStrength(canonical);
  const tokens = canonical
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !['mg', 'ml', 'mcg', 'g', 'tablet', 'capsule', 'syrup', 'suspension'].includes(t));

  const effectiveTokens = tokens.length > 0 ? tokens : canonical.split(' ').filter(Boolean);
  const results: RankedMedicine[] = [];

  for (const m of filtered) {
    const matched = new Set<RankedMedicine['matchedFields'][number]>();
    const brandWords = (m.normalized_brand || normalize(m.brand_name)).split(' ').filter(Boolean);
    const genWords = (m.normalized_generic || normalize(m.generic_name)).split(' ').filter(Boolean);
    const mfgWords = (m.manufacturer ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
    const strCompact = compactStrength(m.strength ?? '');
    const strNums: string[] = (m.strength ?? '').match(/\d+(?:\.\d+)?/g) ?? [];
    const bnCombined = `${m.brand_name_bn ?? ''} ${m.generic_name_bn ?? ''}`.trim();

    let total = 0;
    let matchedCount = 0;

    if (hasBanglaScript(rawClean) && bnCombined && bnCombined.includes(rawClean)) {
      matched.add('bangla');
      total += 1.2;
    }

    if (strCompact && qCompact.includes(strCompact)) {
      matched.add('strength');
      total += 0.45;
    }

    for (const tok of effectiveTokens) {
      if (/^\d+(?:\.\d+)?$/.test(tok)) {
        if (strNums.includes(tok) || strCompact.includes(tok)) {
          matched.add('strength');
          total += 0.65;
          matchedCount++;
        }
        continue;
      }

      const b = tokenSimilarity(tok, brandWords);
      const g = tokenSimilarity(tok, genWords);
      const mf = tokenSimilarity(tok, mfgWords);
      const bnHit = hasBanglaScript(rawClean) && bnCombined.includes(tok);

      const best = Math.max(b.sim * 1.15, g.sim * 1.05, mf.sim * 0.9, bnHit ? 1.1 : 0);
      if (best < 0.72) continue;

      matchedCount++;
      total += best;
      if (b.exact) matched.add('brand');
      if (g.exact) matched.add('generic');
      if (mf.exact) matched.add('manufacturer');
      if (bnHit) matched.add('bangla');
      if ((b.fuzzy || g.fuzzy || mf.fuzzy) && !b.exact && !g.exact && !mf.exact) matched.add('fuzzy');
    }

    if (matchedCount === 0 && !matched.has('bangla') && !matched.has('strength')) continue;
    // Require all user tokens to match when multiple distinct constraints are typed (e.g. "Paracetamol Square" or "Napa 500")
    if (effectiveTokens.length >= 2 && matchedCount < effectiveTokens.length) continue;

    const exactBrandBoost = (m.normalized_brand || normalize(m.brand_name)) === canonical ? 0.5 : 0;
    results.push({
      medicine: m,
      score: total / Math.max(1, effectiveTokens.length) + exactBrandBoost,
      matchedFields: [...matched],
    });
  }

  return results.sort((a, b) => b.score - a.score || a.medicine.brand_name.localeCompare(b.medicine.brand_name)).slice(0, limit);
}
