// Phase 11 Live Browser Verification: Migration 0010 Clinical Guides + Confirmed vs Potential Interactions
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

const PORT = 4198;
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
    console.error(`FAIL  ${name}\n      ${String(e?.message ?? e).split('\n').slice(0, 4).join(' | ')}`);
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
page.setDefaultTimeout(20000);
page.setDefaultNavigationTimeout(20000);
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

try {
  const { data: liveMeds, error: mErr } = await sb
    .from('medicines')
    .select('id,brand_name,dosage_form,strength')
    .order('brand_name');
  if (mErr || !liveMeds?.length) throw new Error(mErr?.message || 'No live medicines');
  const findMed = (brand, form) => liveMeds.find((m) => m.brand_name === brand && (!form || m.dosage_form === form));

  const ace = findMed('Ace', 'Tablet');
  const napa = findMed('Napa', 'Tablet');
  const seclo = findMed('Seclo', 'Capsule');
  const sergel = findMed('Sergel', 'Capsule');
  const alatrol = findMed('Alatrol', 'Tablet');
  const fexo = findMed('Fexo', 'Tablet');
  const bizoran = findMed('Bizoran', 'Tablet');

  await check('1. Live MediGuide displays persisted 0010 DB guides (no missing monograph; strict Source-listed & Not yet pharmacist-reviewed)', async () => {
    // Check list badges show direct DB Clinical guide (not "No monograph") across Ace, Sergel, Alatrol, Bizoran
    await page.goto(`${BASE}/app/guide`, { waitUntil: 'networkidle' });
    await page.getByText(/Showing 16 medicines/i).waitFor({ timeout: 10000 });
    const noMono = await page.getByText(/Registration only · No monograph/i).count();
    if (noMono > 0) throw new Error(`Expected 0 "No monograph" badges in catalogue list, found ${noMono}`);

    for (const [label, med, expectedSnippet] of [
      ['Ace 500 mg', ace, /NLM MedlinePlus: Acetaminophen \(a681004\)/i],
      ['Sergel 20 mg', sergel, /NLM MedlinePlus: Esomeprazole \(a699054\)/i],
      ['Alatrol 10 mg', alatrol, /NLM MedlinePlus: Cetirizine \(a698026\)/i],
      ['Bizoran 5 mg + 20 mg', bizoran, /Olmesartan \(a603006\)/i],
    ]) {
      await page.goto(`${BASE}/app/guide/${med.id}`, { waitUntil: 'networkidle' });
      await page.getByText(expectedSnippet).first().waitFor({ timeout: 10000 });
      await page.getByText(/Not yet pharmacist-reviewed/i).first().waitFor({ timeout: 5000 });
      if ((await page.getByText(/^Pharmacist-reviewed$/i).count()) > 0) {
        throw new Error(`${label} falsely labeled Pharmacist-reviewed`);
      }
      if ((await page.getByText(/Generic-level clinical reference/i).count()) > 0) {
        throw new Error(`${label} fell back to client reference instead of using persisted 0010 DB row`);
      }
      await page.getByRole('button', { name: 'Expand all' }).click();
      await page.getByText('Pregnancy information').first().waitFor({ timeout: 5000 });
      await page.getByText('Breastfeeding information').first().waitFor({ timeout: 5000 });
    }

    // Verify Seclo detail separates confirmed (clopidogrel) vs potential (esomeprazole) interactions cleanly
    await page.goto(`${BASE}/app/guide/${seclo.id}`, { waitUntil: 'networkidle' });
    await page.getByText(/Confirmed clinical evidence/i).first().waitFor({ timeout: 8000 });
    await page.getByText(/Potential \/ incomplete evidence/i).first().waitFor({ timeout: 8000 });
    return '16/16 live guides populated; Ace/Sergel/Alatrol/Bizoran/Seclo provenance + evidence separation verified';
  });

  await check('2. Live MediSafe displays 0010 DB potential vs confirmed pairs accurately without duplicate cards', async () => {
    // 2a. Seclo + Sergel -> exactly 1 "Potential / incomplete evidence" card from DB (never shown as "Confirmed interaction")
    await page.goto(`${BASE}/app/safe?ids=${seclo.id},${sergel.id}`, { waitUntil: 'networkidle' });
    await page.getByText(/Interaction check summary/i).waitFor({ timeout: 8000 });
    const potCount = await page.getByText('Potential / incomplete evidence').count();
    const confCount = await page.getByText('Confirmed interaction').count();
    const clientDupCount = await page.getByText('Potential / Same-class overlap').count();
    if (potCount !== 1) throw new Error(`Expected exactly 1 DB potential card for Seclo+Sergel, got ${potCount}`);
    if (confCount !== 0) throw new Error(`Potential pair mislabeled as Confirmed interaction (${confCount})`);
    if (clientDupCount !== 0) throw new Error(`Duplicate overlap card rendered alongside DB row (${clientDupCount})`);

    // 2b. Alatrol + Fexo -> exactly 1 DB potential card, zero confirmed, Bangla toggle works
    await page.goto(`${BASE}/app/safe?ids=${alatrol.id},${fexo.id}`, { waitUntil: 'networkidle' });
    await page.getByText('Potential / incomplete evidence').waitFor({ timeout: 8000 });
    if ((await page.getByText('Confirmed interaction').count()) !== 0) {
      throw new Error('Alatrol+Fexo potential overlap mislabeled as Confirmed interaction');
    }
    await page.getByRole('button', { name: 'বাংলা' }).click();
    await page.getByText(/সেটিরিজিন ও ফেক্সোফেনাডিন উভয়ই অ্যান্টিহিস্টামিন/).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'English' }).click();

    // 2c. Seclo + unlisted Clopidogrel -> 1 Confirmed interaction (Severity: major) from live 0010 DB
    await page.goto(`${BASE}/app/safe?ids=${seclo.id}`, { waitUntil: 'networkidle' });
    await page.getByLabel(/Optional unlisted medicine/i).fill('Clopidogrel');
    await page.getByRole('button', { name: 'Add unlisted' }).click();
    await page.getByText('Confirmed interaction').waitFor({ timeout: 8000 });
    await page.getByText('Severity: major').first().waitFor({ timeout: 5000 });
    await page.getByText(/Source-listed · Not pharmacist-reviewed/i).first().waitFor({ timeout: 5000 });

    // 2d. Napa + Ace -> Duplicate active ingredient: Paracetamol
    await page.goto(`${BASE}/app/safe?ids=${napa.id},${ace.id}`, { waitUntil: 'networkidle' });
    await page.getByText(/Duplicate active ingredient: Paracetamol/i).waitFor({ timeout: 8000 });
    if (pageErrors.length) throw new Error(`Uncaught page errors: ${pageErrors.join(' ; ')}`);

    return 'Seclo+Sergel (potential, 0 dupes), Alatrol+Fexo (potential+BN), Seclo+Clopidogrel (confirmed major) & Napa+Ace verified';
  });
} finally {
  await browser.close();
  server.kill();
}

console.log(`\nPHASE 11 LIVE E2E SUMMARY: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
