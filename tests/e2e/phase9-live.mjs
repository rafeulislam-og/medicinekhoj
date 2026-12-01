// Phase 9 Real-Browser & Live Supabase Security Verification: MediSafe + MediCompare
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function loadEnv() {
  try {
    const raw = readFileSync(resolve(process.cwd(), '.env.local'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {
    // rely on process.env
  }
}

loadEnv();
const sbUrl = process.env.VITE_SUPABASE_URL;
const sbKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
if (!sbUrl || !sbKey) {
  console.error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY');
  process.exit(1);
}

const PORT = 4192;
const BASE = `http://127.0.0.1:${PORT}`;
let passed = 0;
let failed = 0;

async function check(name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    passed++;
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''} (${Date.now() - t0}ms)`);
  } catch (e) {
    failed++;
    console.error(`FAIL  ${name}\n      ${String(e?.message ?? e).split('\n')[0]}`);
  }
}

const server = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  { stdio: 'ignore' },
);

for (let i = 0; i < 40; i++) {
  try {
    const r = await fetch(BASE);
    if (r.ok) break;
  } catch {
    // wait
  }
  await new Promise((r) => setTimeout(r, 200));
}

const sb = createClient(sbUrl, sbKey, { auth: { persistSession: false } });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.setDefaultTimeout(15000);
page.setDefaultNavigationTimeout(15000);
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

try {
  // Fetch live starter IDs from Supabase for deterministic browser flows
  const { data: liveMeds, error: medErr } = await sb
    .from('medicines')
    .select('id,brand_name,generic_name,strength,dosage_form')
    .in('brand_name', ['Napa', 'Napa Extra', 'Zimax']);
  if (medErr) throw new Error(medErr.message);

  const napaId = (liveMeds ?? []).find((m) => m.brand_name === 'Napa' && m.dosage_form === 'Tablet')?.id;
  const napaExtraId = (liveMeds ?? []).find((m) => m.brand_name === 'Napa Extra')?.id;
  const zimaxId = (liveMeds ?? []).find((m) => m.brand_name === 'Zimax')?.id;

  await check('1. Live MediSafe: duplicate Paracetamol (Napa + Napa Extra), verified watch-outs (Zimax/warfarin & Caffeine/ciprofloxacin), unlisted warning & disclaimers', async () => {
    if (!napaId || !napaExtraId || !zimaxId) throw new Error('Missing starter medicines in live DB');
    await page.goto(`${BASE}/app/safe?ids=${zimaxId},${napaExtraId},${napaId}`, { waitUntil: 'networkidle' });
    await page.getByText(/Duplicate active ingredient: Paracetamol/i).waitFor({ timeout: 10000 });
    await page.getByText(/Reference watch-outs involving other substances/i).waitFor({ timeout: 10000 });
    await page.getByText(/Absence of a database hit never establishes safety/i).waitFor({ timeout: 10000 });

    // Unlisted medicine warning + bilingual toggle
    await page.getByLabel(/Optional unlisted medicine/i).fill('Unknown Tonic');
    await page.getByRole('button', { name: 'Add unlisted' }).click();
    await page.getByText(/Unlisted medicine warning: Unknown Tonic/i).waitFor({ timeout: 5000 });

    await page.getByRole('button', { name: 'বাংলা' }).click();
    await page.getByText(/মিথস্ক্রিয়া না পাওয়া মানেই নিরাপদ নয়/).waitFor({ timeout: 5000 });
    await page.getByText(/সিপ্রোফ্লক্সাসিন শরীরে ক্যাফেইনের প্রভাব বাড়াতে/).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'English' }).click();

    // Unauthenticated Safety Check History asks to sign in
    await page.getByRole('button', { name: 'Safety Check History' }).click();
    await page.getByText(/Sign in/i).first().waitFor({ timeout: 5000 });
    return 'duplicate ingredient + verified watch-outs + disclaimers + EN/BN toggle + history gate verified';
  });

  await check('2. Live MediCompare desktop (1440px): 14 comparison rows, difference highlight, interchangeability warning & missing price honesty', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/app/compare?ids=${napaId},${napaExtraId}`, { waitUntil: 'networkidle' });
    await page.getByText(/Shared generic does not guarantee interchangeability/i).waitFor({ timeout: 10000 });

    for (const rowLabel of [
      'Brand name',
      'Generic name',
      'Active ingredients',
      'Strength',
      'Dosage form',
      'Release mechanism',
      'Manufacturer',
      'Verified price',
      'Approved uses',
      'Common side effects',
      'Important warnings',
      'Contraindications',
      'Source references',
      'Verification status',
    ]) {
      const count = await page.getByText(rowLabel, { exact: true }).count();
      if (count < 1) throw new Error(`Missing MediCompare row: ${rowLabel}`);
    }

    // Starter medicines have no fabricated price_bdt, so "Not available" must appear honestly
    const naCount = await page.getByText('Not available').count();
    if (naCount < 1) throw new Error('Expected "Not available" for missing clinical/price cells');

    await page.getByRole('button', { name: /Only differences/i }).click();
    await page.getByRole('button', { name: /Show all 14 rows/i }).waitFor({ timeout: 5000 });
    return `14 rows rendered (${naCount} honest "Not available" cells)`;
  });

  await check('3. Live MediCompare mobile (390x844): stacked cards with zero horizontal overflow & Bangla toggle', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/app/compare?ids=${napaId},${napaExtraId}`, { waitUntil: 'networkidle' });
    await page.getByText(/Shared generic does not guarantee interchangeability/i).waitFor({ timeout: 10000 });

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    if (overflow) throw new Error('Horizontal overflow detected at 390px viewport');

    await page.getByRole('button', { name: 'বাংলা' }).click();
    await page.getByText(/একই জেনেরিক মানেই সরাসরি বিকল্প নয়/).waitFor({ timeout: 5000 });
    return 'mobile 390px stacked view overflow=0 + Bangla toggle OK';
  });

  await check('4. Live Supabase RLS: post-0008 safety_checks & medicine_comparisons isolated; 3 enriched drug_interactions live', async () => {
    const chkRes = await sb.from('safety_checks').select('id,title').limit(5);
    if (chkRes.error) throw new Error(`safety_checks probe failed: ${chkRes.error.message}`);
    if ((chkRes.data?.length ?? 0) > 0) throw new Error('Anonymous client read safety_checks rows!');

    const cmpRes = await sb.from('medicine_comparisons').select('id,title').limit(5);
    if (cmpRes.error) throw new Error(`medicine_comparisons probe failed: ${cmpRes.error.message}`);
    if ((cmpRes.data?.length ?? 0) > 0) throw new Error('Anonymous client read medicine_comparisons rows!');

    const { data: intRows, error: intErr } = await sb
      .from('drug_interactions')
      .select('id,verified,description_bn,evidence_level')
      .limit(10);
    if (intErr) throw new Error(intErr.message);
    if ((intRows ?? []).length !== 3) throw new Error(`Expected 3 drug_interactions rows, got ${intRows?.length ?? 0}`);
    if ((intRows ?? []).some((r) => !r.verified || !r.description_bn || r.evidence_level !== 'confirmed')) {
      throw new Error('drug_interactions missing verified/description_bn/evidence_level after 0008');
    }
    if (pageErrors.length > 0) throw new Error(`Page errors: ${pageErrors.join(' | ')}`);
    return `verified=${intRows?.length ?? 0} enriched drug_interactions visible, 0 private rows leaked, 0 page errors`;
  });
} finally {
  await browser.close();
  server.kill('SIGTERM');
}

console.log(`\nPhase 9 live summary: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
