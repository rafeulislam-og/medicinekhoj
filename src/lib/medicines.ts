import { db } from './db';
import { expandOcrAliases, normalize, repairOcrConfusables, type CatalogueMedicine } from './parse';
import { buildFetchPrefixes, rankMedicines, type RankedMedicine, type SearchFilters } from './search';

export interface Medicine extends CatalogueMedicine {
  brand_name_bn?: string | null;
  generic_name_bn?: string | null;
  release_mechanism?: string | null;
  dgda_reg_no?: string | null;
  source_id?: string | null;
  source_ref?: string | null;
  image_url?: string | null;
  image_source?: string | null;
  verified_at?: string | null;
  created_at?: string;
}

export interface Ingredient {
  id: string;
  medicine_id: string;
  ingredient_name: string;
  normalized_name: string;
  strength: string;
  icd11_code?: string | null;
}

export interface Guide {
  id: string;
  medicine_id: string;
  uses?: string;
  mechanism?: string;
  benefits?: string;
  side_effects?: string;
  warnings?: string;
  contraindications?: string;
  pregnancy_info?: string;
  storage?: string;
  source_id?: string | null;
  source_ref?: string | null;
  reviewed_at?: string | null;
  reviewed_by?: string | null;
  verification: 'unverified' | 'source_listed' | 'verified';
}

export interface Source {
  id: string;
  name: string;
  url?: string | null;
  licence_note?: string | null;
  retrieved_at?: string | null;
}

/**
 * Multi-field search supporting brand, generic, strength, manufacturer, Bangla script/transliteration,
 * and typo-tolerant spelling variations.
 */
export async function searchMedicinesDetailed(
  q: string,
  limit = 40,
  filters: SearchFilters = {},
): Promise<RankedMedicine[]> {
  const trimmed = q.trim();
  if (!trimmed) {
    const base = await db.list<Medicine>('medicines', { order: ['brand_name'], limit: Math.max(limit, 100) });
    return rankMedicines('', base, filters, limit);
  }

  const prefixes = buildFetchPrefixes(trimmed);
  const byId = new Map<string, Medicine>();
  const cols = ['brand_name', 'generic_name', 'strength', 'manufacturer', 'dosage_form'];

  // Fetch candidates for both the raw term and short phonetic/prefix stems so spelling typos still retrieve candidates
  const queries = [...new Set([trimmed, ...prefixes])].slice(0, 5);
  await Promise.all(
    queries.map(async (term) => {
      const rows = await db.list<Medicine>('medicines', { search: { cols, q: term }, order: ['brand_name'], limit: 80 });
      rows.forEach((m) => byId.set(m.id, m));
    }),
  );

  // If short/typo query yielded very few prefix hits (e.g. 1st-letter typo or Bangla script when *_bn columns aren't searched), scan up to 500 catalogue rows
  if (byId.size < 5) {
    const fallback = await db.list<Medicine>('medicines', { order: ['brand_name'], limit: 500 });
    fallback.forEach((m) => byId.set(m.id, m));
  }

  return rankMedicines(trimmed, [...byId.values()], filters, limit);
}

export async function searchMedicines(q: string, limit = 20): Promise<Medicine[]> {
  const ranked = await searchMedicinesDetailed(q, limit);
  return ranked.map((r) => r.medicine);
}

export async function loadIngredients(ids: string[]) {
  return db.list<Ingredient>('medicine_ingredients', { in: { medicine_id: ids } });
}

/**
 * Retrieve live catalogue candidates for OCR text by scanning catalogue entries and querying
 * short brand/generic/Bangla/repaired tokens so short brand names (e.g. Napa, Ace, Fexo) are never omitted.
 */
export async function candidatesFromText(text: string): Promise<Medicine[]> {
  const expanded = expandOcrAliases(text);
  const rawToks = normalize(expanded).split(' ').filter((t) => t.length >= 3);
  const repairedToks = rawToks.map(repairOcrConfusables).filter((t) => t.length >= 3);
  const searchTerms = [...new Set([...rawToks, ...repairedToks])].slice(0, 14);

  const byId = new Map<string, Medicine>();
  const baseRows = await db.list<Medicine>('medicines', { order: ['brand_name'], limit: 500 });
  baseRows.forEach((m) => byId.set(m.id, m));

  // If the catalogue has >450 rows, also run targeted prefix queries across OCR tokens
  if (baseRows.length >= 450 && searchTerms.length) {
    await Promise.all(
      searchTerms.map(async (tok) => {
        const stem = tok.slice(0, Math.min(4, tok.length));
        const found = await searchMedicines(stem, 20).catch(() => [] as Medicine[]);
        found.forEach((m) => byId.set(m.id, m));
      }),
    );
  }
  return [...byId.values()];
}

export async function ensureUserMedicine(opts: { medicine_id?: string | null; custom_name?: string }): Promise<string> {
  const eq = opts.medicine_id ? { medicine_id: opts.medicine_id } : { custom_name: opts.custom_name };
  const existing = (await db.list<{ id: string }>('user_medicines', { eq, limit: 1 }))[0];
  if (existing) return existing.id;
  const [row] = await db.insert<{ id: string }>('user_medicines', {
    medicine_id: opts.medicine_id ?? null,
    custom_name: opts.custom_name ?? null,
  });
  return row.id;
}

export const medicineLabel = (m: Pick<Medicine, 'brand_name' | 'strength' | 'dosage_form'>) =>
  [m.brand_name, m.strength, m.dosage_form].filter(Boolean).join(' · ');
