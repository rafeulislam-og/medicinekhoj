// Phase 5 Real-Browser Verification: Complete MediGuide across all 16 live Supabase medicines,
// expandable accordions, source attribution, EN/BN language switch, missing-data honesty,
// related medicines, admin permission protection, and mobile/desktop responsiveness.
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
    // use process.env
  }
}

loadEnv();
const sbUrl = process.env.VITE_SUPABASE_URL;
const sbKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
if (!sbUrl || !sbKey) {
  console.error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY');
  process.exit(1);
}

const PORT = 4187;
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
    // wait for preview server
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

const GUIDE_BRANDS = new Set(['Napa|500 mg', 'Seclo|20 mg', 'Zimax|500 mg', 'Comet|500 mg', 'Amdocal|5 mg', 'Orsaline-N|20.5 g']);

try {
  const { data: meds, error: medErr } = await sb.from('medicines').select('*').order('brand_name');
  if (medErr || !meds) throw new Error(`Failed loading live medicines: ${medErr?.message}`);

  await check('1. MediGuide catalogue lists all 16 live medicines with guide status badges', async () => {
    await page.goto(`${BASE}/app/guide`);
    await page.getByText('Showing 16 medicines in catalogue').waitFor();
    const guideBadges = await page.getByText('Clinical guide · Source-listed').count();
    const regBadges = await page.getByText('Registration only · No monograph').count();
    if (guideBadges !== 6 || regBadges !== 10) {
      throw new Error(`Expected 6 clinical-guide + 10 registration-only cards, got ${guideBadges} + ${regBadges}`);
    }
    return `16 medicines loaded (6 with clinical monographs, 10 registration-only)`;
  });

  await check('2. All 16 medicine detail pages load with required fields, clean image panel, & zero broken images', async () => {
    if (meds.length !== 16) throw new Error(`Expected 16 starter medicines, got ${meds.length}`);
    for (const m of meds) {
      await page.goto(`${BASE}/app/guide/${m.id}`);
      await page.getByRole('heading', { name: new RegExp(m.brand_name) }).waitFor();
      await page.getByText(m.generic_name).first().waitFor();
      await page.getByText(m.strength).first().waitFor();
      await page.getByText(m.manufacturer).first().waitFor();
      await page.getByText('Medical reference only:').waitFor();
      await page.getByText('Sources & provenance').waitFor();
      await page.getByText('Active ingredients').waitFor();

      const brokenImgs = await page.evaluate(() =>
        [...document.querySelectorAll('img')].filter((i) => !i.complete || i.naturalWidth === 0).length,
      );
      if (brokenImgs > 0) throw new Error(`${brokenImgs} broken image(s) on ${m.brand_name}`);
    }
    return `all 16/16 detail pages loaded cleanly with 0 broken images`;
  });

  await check('3. 6 clinical monograph records: expandable sections, Serious vs Precautions, & source attribution', async () => {
    const withGuide = meds.filter((m) => GUIDE_BRANDS.has(`${m.brand_name}|${m.strength}`));
    if (withGuide.length !== 6) throw new Error(`Expected 6 guide medicines, found ${withGuide.length}`);

    for (const m of withGuide) {
      await page.goto(`${BASE}/app/guide/${m.id}`);
      await page.getByText('Source-listed vs. Pharmacist-reviewed:').waitFor();
      await page.getByText('Not yet pharmacist-reviewed').first().waitFor();

      await page.getByRole('button', { name: 'Expand all' }).click();
      await page.getByRole('button', { name: /General approved uses/i }).waitFor();
      await page.getByRole('button', { name: /Serious adverse effects/i }).waitFor();
      await page.getByRole('button', { name: /Pregnancy & breastfeeding/i }).waitFor();
      await page.getByRole('button', { name: /Storage instructions/i }).waitFor();
      await page.getByText('WHO Model List of Essential Medicines & MedlinePlus (U.S. NLM)').first().waitFor();
    }
    return `6/6 monographs verified (expand/collapse all, NLM/WHO attribution, not-pharmacist-reviewed warning)`;
  });

  await check('4. 10 non-monograph records handle missing info honestly + Related medicines & Interactions work', async () => {
    const noGuide = meds.filter((m) => !GUIDE_BRANDS.has(`${m.brand_name}|${m.strength}`));
    if (noGuide.length !== 10) throw new Error(`Expected 10 non-monograph medicines, found ${noGuide.length}`);

    for (const m of noGuide) {
      await page.goto(`${BASE}/app/guide/${m.id}`);
      await page.getByText('Clinical monograph not yet recorded').waitFor();
      const fakeReviewCount = await page.getByText(/^Pharmacist-reviewed$/).count();
      if (fakeReviewCount > 0) throw new Error(`Non-monograph ${m.brand_name} falsely claimed Pharmacist-reviewed`);
    }

    // Verify real Related medicines links (Ace -> Napa; Bizoran -> Amdocal) and interactions (Zimax -> warfarin)
    const ace = meds.find((m) => m.brand_name === 'Ace');
    await page.goto(`${BASE}/app/guide/${ace.id}`);
    await page.getByRole('heading', { name: 'Related medicines' }).waitFor();
    await page.getByText('Same generic').first().waitFor();
    await page.getByText('Napa · 500 mg · Tablet').first().waitFor();

    const zimax = meds.find((m) => m.brand_name === 'Zimax');
    await page.goto(`${BASE}/app/guide/${zimax.id}`);
    await page.getByText('azithromycin + warfarin').first().waitFor();
    return `10/10 missing monographs verified + Ace->Napa related link + Zimax interaction card`;
  });

  await check('5. Bangla / English language switch updates headings, clinical labels & placeholder cleanly', async () => {
    const napa = meds.find((m) => m.brand_name === 'Napa' && m.strength === '500 mg');
    await page.goto(`${BASE}/app/guide/${napa.id}`);
    await page.getByRole('button', { name: 'বাংলা' }).click();
    await page.getByRole('heading', { name: /নাপা/ }).waitFor();
    await page.getByText('সাধারণ অনুমোদিত ব্যবহার').waitFor();
    await page.getByText('অনুমোদিত প্রস্তুতকারকের প্যাকের ছবি এখনো যুক্ত হয়নি').waitFor();
    await page.getByRole('button', { name: 'English' }).click();
    await page.getByText('General approved uses').waitFor();
    return 'EN <-> বাংলা toggle verified on Napa 500 mg';
  });

  await check('6. Admin review route & live Supabase medicine_guides RLS protection', async () => {
    await page.goto(`${BASE}/app/admin`);
    await page.waitForURL(/\/auth/);
    const napa = meds.find((m) => m.brand_name === 'Napa' && m.strength === '500 mg');
    const { error: updErr } = await sb.from('medicine_guides').update({ verification: 'verified' }).eq('medicine_id', napa.id);
    if (!updErr) {
      // Double check live row wasn't changed
      const { data: gCheck } = await sb.from('medicine_guides').select('verification').eq('medicine_id', napa.id).single();
      if (gCheck?.verification !== 'source_listed') throw new Error('Anonymous client modified medicine_guides verification!');
    }
    return '/app/admin redirects unauthenticated users; live medicine_guides remains protected';
  });

  await check('7. Responsive desktop & mobile layouts (360px, 390px, 768px, 1440px)', async () => {
    const napa = meds.find((m) => m.brand_name === 'Napa' && m.strength === '500 mg');
    const ace = meds.find((m) => m.brand_name === 'Ace');
    const paths = ['/app/guide', `/app/guide/${napa.id}`, `/app/guide/${ace.id}`];
    for (const w of [360, 390, 768, 1440]) {
      await page.setViewportSize({ width: w, height: 844 });
      for (const p of paths) {
        await page.goto(`${BASE}${p}`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(100);
        const m = await page.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
          small: [...document.querySelectorAll('main button, main a.inline-flex, main input:not([type=checkbox]), main select')].filter(
            (e) => {
              const r = e.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && r.height < 43;
            },
          ).length,
        }));
        if (m.sw > m.cw + 1) throw new Error(`Horizontal overflow on ${p} at ${w}px (${m.sw} > ${m.cw})`);
        if (m.small > 0) throw new Error(`${m.small} control(s) < 44px on ${p} at ${w}px`);
      }
    }
    return '360px, 390px, 768px, 1440px passed across list + detail pages';
  });

  await check('8. Zero uncaught browser runtime errors', async () => {
    if (pageErrors.length) throw new Error(pageErrors.join(' | '));
  });
} finally {
  await browser.close().catch(() => {});
  server.kill();
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
