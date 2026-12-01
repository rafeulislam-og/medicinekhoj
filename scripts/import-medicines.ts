/**
 * Server-side medicine CSV import (uses the same validation & normalization as the admin UI).
 *   npx tsx scripts/import-medicines.ts <file.csv> --source "<source name>" [--url "<url>"] [--level unverified|source_listed] [--dry-run]
 * Requires VITE_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) in .env.local / env.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { computeCoverageReport, coverageToCsv, dedupeKey, errorsToCsv, validateImport } from '../src/lib/csvImport';

for (const envFile of ['.env.local', '.env']) {
  const p = resolve(process.cwd(), envFile);
  if (existsSync(p) && typeof process.loadEnvFile === 'function') process.loadEnvFile(p);
}

const args = process.argv.slice(2);
const file = args[0];
const opt = (n: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const dry = args.includes('--dry-run');
const sourceName = opt('source')?.trim();
const sourceUrl = opt('url')?.trim() || null;
const level = (opt('level') ?? 'unverified') as 'unverified' | 'source_listed';

if (!file || !sourceName) {
  console.error('Usage: tsx scripts/import-medicines.ts <file.csv> --source "<name>" [--url "<url>"] [--level unverified|source_listed] [--dry-run]');
  process.exit(1);
}
if (!['unverified', 'source_listed'].includes(level)) {
  console.error('--level must be unverified or source_listed (verification is a manual admin step)');
  process.exit(1);
}

const url = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL)?.trim();
const key = (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
if (!dry && (!url || !key)) {
  console.error('Set VITE_SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) in .env.local.');
  process.exit(1);
}

const csv = readFileSync(file, 'utf8');
const sb = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;

async function getOrCreateSource(name: string, sUrl: string | null) {
  const existing = sUrl
    ? await sb!.from('medicine_sources').select('id').eq('name', name).eq('url', sUrl).maybeSingle()
    : await sb!.from('medicine_sources').select('id').eq('name', name).is('url', null).maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) return existing.data;
  const inserted = await sb!.from('medicine_sources').insert({ name, url: sUrl, retrieved_at: new Date().toISOString().slice(0, 10) }).select('id').single();
  if (inserted.error) throw inserted.error;
  return inserted.data;
}

async function main() {
  let existing = new Set<string>();
  if (sb) {
    const keys: string[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from('medicines').select('normalized_brand,strength,dosage_form,manufacturer').range(from, from + 999);
      if (error) throw error;
      keys.push(...data.map((m) => dedupeKey(m)));
      if (data.length < 1000) break;
    }
    existing = new Set(keys);
  }
  const res = validateImport(csv, existing);
  console.log(`rows=${res.total} valid=${res.valid.length} duplicates=${res.duplicates.length} errors=${res.errors.length}`);
  const errs = [...res.errors, ...res.duplicates];
  if (errs.length) {
    const out = `import-errors-${Date.now()}.csv`;
    writeFileSync(out, errorsToCsv(errs));
    console.log(`error report: ${out}`);
  }
  if (dry || !sb) {
    const dryStats = computeCoverageReport(
      res.valid.map((v, i) => ({ ...v, id: String(i), verification: level })),
      new Set(res.valid.map((v, i) => (v.ingredients.length ? String(i) : '')).filter(Boolean)),
      [],
    );
    console.log('dry-run coverage preview:\n' + coverageToCsv(dryStats));
    return;
  }

  const src = await getOrCreateSource(sourceName!, sourceUrl);
  const rows = res.valid.map((r) => ({ id: crypto.randomUUID(), r }));
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const { error } = await sb.from('medicines').insert(chunk.map(({ id, r }) => ({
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
      source_id: src.id,
      source_ref: r.source_ref,
      verification: level,
    })));
    if (error) throw error;
    const ing = chunk.flatMap(({ id, r }) => r.ingredients.map((g) => ({ medicine_id: id, ...g })));
    if (ing.length) {
      const { error: e2 } = await sb.from('medicine_ingredients').upsert(ing, { onConflict: 'medicine_id,normalized_name', ignoreDuplicates: true });
      if (e2) throw e2;
    }
    console.log(`inserted ${Math.min(i + 200, rows.length)}/${rows.length}`);
  }
  await sb.from('import_runs').insert({ source_id: src.id, filename: file, total_rows: res.total, inserted_rows: rows.length, skipped_rows: errs.length, errors: errs });
  console.log(`done. imported as "${level}"`);
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
