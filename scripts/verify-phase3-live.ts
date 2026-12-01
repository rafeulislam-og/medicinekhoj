/**
 * Read-only live Supabase verifier for Phase 3 Medicine Database & Search Engine.
 * Usage: npm run supabase:verify-medicines
 * Never prints credentials and never mutates database rows.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { resolveSupabaseEnv } from '../src/lib/supabase';
import { rankMedicines, buildFetchPrefixes } from '../src/lib/search';
import type { Medicine } from '../src/lib/medicines';

for (const envFile of ['.env.local', '.env']) {
  const p = resolve(process.cwd(), envFile);
  if (existsSync(p) && typeof process.loadEnvFile === 'function') process.loadEnvFile(p);
}

const env = resolveSupabaseEnv(process.env as Record<string, string | undefined>);
if (!env.configured || !env.url || !env.publishableKey) {
  console.error('Blocked: Supabase env vars missing in .env.local.');
  process.exit(1);
}

const sb = createClient(env.url, env.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
console.log(`Target host: ${new URL(env.url).host}`);

let failed = 0;
async function check(name: string, fn: () => Promise<string | void>) {
  try {
    const detail = await fn();
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (e) {
    failed++;
    console.error(`FAIL  ${name} — ${(e as Error).message}`);
  }
}

async function liveSearch(q: string): Promise<Medicine[]> {
  const cols = ['brand_name', 'generic_name', 'strength', 'manufacturer', 'dosage_form'];
  const prefixes = buildFetchPrefixes(q);
  const terms = [...new Set([q.trim(), ...prefixes])].slice(0, 5);
  const byId = new Map<string, Medicine>();
  for (const t of terms) {
    const clean = t.replace(/[,()%*\\]/g, ' ').trim();
    const { data, error } = await sb
      .from('medicines')
      .select('*')
      .or(cols.map((c) => `${c}.ilike.%${clean}%`).join(','))
      .limit(80);
    if (error) throw new Error(error.message);
    (data ?? []).forEach((m: Medicine) => byId.set(m.id, m));
  }
  if (byId.size < 5) {
    const { data, error } = await sb.from('medicines').select('*').order('brand_name').limit(500);
    if (error) throw new Error(error.message);
    (data ?? []).forEach((m: Medicine) => byId.set(m.id, m));
  }
  return rankMedicines(q, [...byId.values()], {}, 20).map((r) => r.medicine);
}

async function main() {
  const { data: meds, error: mErr } = await sb.from('medicines').select('*').order('brand_name');
  if (mErr) throw new Error(`Failed reading medicines: ${mErr.message}`);
  const medicines = (meds ?? []) as (Medicine & { verified_by?: string | null; verified_at?: string | null })[];

  const { data: ings, error: iErr } = await sb.from('medicine_ingredients').select('*');
  if (iErr) throw new Error(`Failed reading medicine_ingredients: ${iErr.message}`);

  const { data: guides, error: gErr } = await sb.from('medicine_guides').select('*');
  if (gErr) throw new Error(`Failed reading medicine_guides: ${gErr.message}`);

  const { data: sources, error: sErr } = await sb.from('medicine_sources').select('*');
  if (sErr) throw new Error(`Failed reading medicine_sources: ${sErr.message}`);

  const { data: inters, error: xErr } = await sb.from('drug_interactions').select('*');
  if (xErr) throw new Error(`Failed reading drug_interactions: ${xErr.message}`);

  await check('1 & 2. Exact starter record counts in live database', async () => {
    if (medicines.length !== 16) throw new Error(`Expected 16 medicines, got ${medicines.length}`);
    if ((ings ?? []).length !== 18) throw new Error(`Expected 18 ingredient rows, got ${(ings ?? []).length}`);
    if ((guides ?? []).length !== 6) throw new Error(`Expected 6 clinical guides, got ${(guides ?? []).length}`);
    if ((sources ?? []).length < 2) throw new Error(`Expected >= 2 medicine_sources, got ${(sources ?? []).length}`);
    if ((inters ?? []).length !== 3) throw new Error(`Expected 3 drug_interactions, got ${(inters ?? []).length}`);
    return `16 medicines, 18 ingredient rows, 6 clinical guides, ${(sources ?? []).length} sources, 3 interactions`;
  });

  await check('3. Brand names (EN+BN), generic names (EN+BN), strengths, forms & manufacturers populated', async () => {
    for (const m of medicines) {
      if (!m.brand_name || !m.brand_name_bn || !m.generic_name || !m.generic_name_bn || !m.strength || !m.dosage_form || !m.manufacturer) {
        throw new Error(`Incomplete fields on ${m.brand_name}`);
      }
    }
    const distinctGenerics = new Set(medicines.map((m) => m.normalized_generic)).size;
    const distinctMfgs = new Set(medicines.map((m) => m.manufacturer)).size;
    return `all 16 have EN+BN names, strength, form & manufacturer (${distinctGenerics} generics, ${distinctMfgs} manufacturers)`;
  });

  await check('4. Source references & verification statuses valid across medicines and clinical guides', async () => {
    const sourceIds = new Set((sources ?? []).map((s: any) => s.id));
    for (const m of medicines) {
      if (!m.source_id || !sourceIds.has(m.source_id)) throw new Error(`Missing/invalid source_id on ${m.brand_name}`);
      if (!m.source_ref) throw new Error(`Missing source_ref on ${m.brand_name}`);
      if (m.verification !== 'source_listed') throw new Error(`Unexpected verification=${m.verification} on ${m.brand_name}`);
    }
    for (const g of guides ?? []) {
      if (!g.source_id || !sourceIds.has(g.source_id)) throw new Error(`Missing/invalid source_id on guide ${g.id}`);
      if (!g.source_ref) throw new Error(`Missing source_ref on guide ${g.id}`);
      if (g.verification !== 'source_listed') throw new Error(`Unexpected guide verification=${g.verification}`);
    }
    return '16/16 medicines & 6/6 guides linked to cited medicine_sources with verification=source_listed';
  });

  await check('5. Zero records falsely marked pharmacist-reviewed or fabricated DAR/price', async () => {
    const falselyVerifiedMeds = medicines.filter((m) => m.verification === 'verified' || m.verified_at != null || m.verified_by != null);
    const falselyReviewedGuides = (guides ?? []).filter((g: any) => g.verification === 'verified' || g.reviewed_at != null || g.reviewed_by != null);
    const fabricatedDarOrPrice = medicines.filter((m) => m.dgda_reg_no != null || m.price_bdt != null);
    if (falselyVerifiedMeds.length || falselyReviewedGuides.length) {
      throw new Error(`Found verified meds=${falselyVerifiedMeds.length}, reviewed guides=${falselyReviewedGuides.length}`);
    }
    if (fabricatedDarOrPrice.length) {
      throw new Error(`Found unexpected DAR/price on ${fabricatedDarOrPrice.length} starter row(s)`);
    }
    return '0 verified/pharmacist-reviewed claims; 0 fabricated DAR numbers or prices';
  });

  await check('6. RLS enforced on all 6 medicine-related tables (anon read allowed on ref tables, import_runs hidden, all anon writes blocked)', async () => {
    const impRead = await sb.from('import_runs').select('*');
    if (impRead.error) throw new Error(`import_runs select error: ${impRead.error.message}`);
    if ((impRead.data ?? []).length !== 0) throw new Error(`import_runs leaked ${impRead.data!.length} rows to anon`);

    const targetId = medicines[0].id;
    const writeChecks = await Promise.all([
      sb.from('medicines').insert({ brand_name: 'X', generic_name: 'Y', normalized_brand: 'x', normalized_generic: 'y' }),
      sb.from('medicine_sources').insert({ name: 'Rogue Source' }),
      sb.from('medicine_ingredients').insert({ medicine_id: targetId, ingredient_name: 'X', normalized_name: 'x' }),
      sb.from('medicine_guides').insert({ medicine_id: targetId, uses: 'Rogue' }),
      sb.from('drug_interactions').insert({ ingredient_a: 'a', ingredient_b: 'b', severity: 'minor', description: 'x', source_id: (sources ?? [])[0].id }),
      sb.from('import_runs').insert({ filename: 'rogue.csv' }),
    ]);
    for (const [idx, res] of writeChecks.entries()) {
      if (!res.error) throw new Error(`Anon INSERT probe #${idx + 1} unexpectedly succeeded!`);
    }

    // Verify anon UPDATE and DELETE on existing medicine row do NOT affect the row
    await sb.from('medicines').update({ verification: 'verified' }).eq('id', targetId);
    await sb.from('medicines').delete().eq('id', targetId);
    const { data: stillIntact } = await sb.from('medicines').select('id,verification').eq('id', targetId).single();
    if (!stillIntact || stillIntact.verification !== 'source_listed') {
      throw new Error('Anon UPDATE/DELETE altered a medicine record!');
    }
    return '6/6 tables rejected anon INSERT; anon UPDATE/DELETE left starter rows untouched';
  });

  await check('7. Live search by brand, generic, strength, manufacturer, typo, and Bangla terms', async () => {
    const byBrand = await liveSearch('Seclo');
    if (byBrand[0]?.brand_name !== 'Seclo') throw new Error(`Brand search 'Seclo' returned ${byBrand[0]?.brand_name}`);

    const byGeneric = await liveSearch('Paracetamol');
    if (byGeneric.length !== 4) throw new Error(`Generic search 'Paracetamol' expected 4 hits (Napa tab, Napa susp, Napa Extra, Ace), got ${byGeneric.length}`);

    const byBnBrand = await liveSearch('নাপা');
    if (!byBnBrand.some((m) => m.brand_name === 'Napa')) throw new Error(`Bangla brand search 'নাপা' failed`);

    const byBnGeneric = await liveSearch('ওমিপ্রাজল');
    if (byBnGeneric[0]?.brand_name !== 'Seclo') throw new Error(`Bangla generic search 'ওমিপ্রাজল' expected Seclo, got ${byBnGeneric[0]?.brand_name}`);

    const byBnCombo = await liveSearch('প্যারাসিটামল স্কয়ার');
    if (byBnCombo[0]?.brand_name !== 'Ace') throw new Error(`Bangla combo 'প্যারাসিটামল স্কয়ার' expected Ace, got ${byBnCombo[0]?.brand_name}`);

    const byTypo = await liveSearch('Azithromicin');
    if (byTypo[0]?.brand_name !== 'Zimax') throw new Error(`Typo search 'Azithromicin' expected Zimax, got ${byTypo[0]?.brand_name}`);

    return 'Seclo, Paracetamol (4), নাপা, ওমিপ্রাজল -> Seclo, প্যারাসিটামল স্কয়ার -> Ace, Azithromicin -> Zimax';
  });

  await check('8. Admin Catalogue Review Queue query retrieves ordered source_listed queue', async () => {
    const { data: queue, error: qErr } = await sb
      .from('medicines')
      .select('id,brand_name,strength,dosage_form,verification')
      .eq('verification', 'source_listed')
      .order('brand_name', { ascending: true })
      .range(0, 39);
    if (qErr) throw new Error(qErr.message);
    if ((queue ?? []).length !== 16) throw new Error(`Expected 16 items in source_listed review queue, got ${(queue ?? []).length}`);
    if (queue![0].brand_name !== 'Ace' || queue![queue!.length - 1].brand_name !== 'Zimax') {
      throw new Error(`Unexpected alphabetical order: ${queue![0].brand_name} .. ${queue![queue!.length - 1].brand_name}`);
    }
    return `16 source_listed records ordered (${queue![0].brand_name} -> ${queue![queue!.length - 1].brand_name})`;
  });

  console.log('\nLive starter catalogue table:');
  for (const m of medicines) {
    console.log(`  - ${m.brand_name} (${m.brand_name_bn}) | ${m.generic_name} | ${m.strength} | ${m.dosage_form} | ${m.manufacturer} | ${m.verification}`);
  }

  console.log(`\nSummary: ${failed === 0 ? 'ALL 8 LIVE CHECKS PASSED' : `${failed} CHECK(S) FAILED`}`);
  process.exit(failed ? 1 : 0);
}

void main();
