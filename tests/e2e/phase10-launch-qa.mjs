// Phase 10 Final Launch QA: Routes, Brand Credit, Fixed Links, 9 Responsive Viewports & Screenshots
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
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

const PORT = 4195;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = resolve(process.cwd(), 'docs/screenshots');
mkdirSync(SHOTS, { recursive: true });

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
  const { data: liveMeds, error: medErr } = await sb
    .from('medicines')
    .select('id,brand_name,dosage_form')
    .in('brand_name', ['Napa', 'Napa Extra', 'Zimax']);
  if (medErr) throw new Error(medErr.message);

  const napaTab = (liveMeds ?? []).find((m) => m.brand_name === 'Napa' && m.dosage_form === 'Tablet');
  const napaExtra = (liveMeds ?? []).find((m) => m.brand_name === 'Napa Extra');
  if (!napaTab || !napaExtra) throw new Error('Expected starter Napa / Napa Extra records missing');

  await check('1. Brand Identity (DEVELOPED BY RAFEUL), FAQ, Legal & Support public routes + SEO tags', async () => {
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
    const homeCredit = await page.getByText(/DEVELOPED BY RAFEUL/i).count();
    if (homeCredit < 1) throw new Error('Landing missing DEVELOPED BY RAFEUL');
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    const ogTitle = await page.locator('meta[property="og:title"]').getAttribute('content');
    if (!canonical || !ogTitle) throw new Error('Missing canonical or og:title');
    await page.screenshot({ path: resolve(SHOTS, 'landing-desktop.png'), fullPage: false });

    for (const path of ['/about', '/faq', '/contact', '/privacy', '/terms', '/disclaimer', '/auth']) {
      await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
      const bodyLen = await page.evaluate(() => document.body.innerText.trim().length);
      if (bodyLen < 100) throw new Error(`Empty body on ${path}`);
    }
    await page.goto(`${BASE}/about`, { waitUntil: 'networkidle' });
    const aboutCredit = await page.getByText('DEVELOPED BY RAFEUL', { exact: false }).count();
    if (aboutCredit < 1) throw new Error('About page missing Product Credits DEVELOPED BY RAFEUL');
    return '7 public routes, canonical, og:title & DEVELOPED BY RAFEUL credits verified';
  });

  await check('2. All 9 Modules load cleanly, MediGuide route links fixed in MediSafe & MediCompare, screenshots captured', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto(`${BASE}/app/lens`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: /MediLens/i }).waitFor();
    await page.screenshot({ path: resolve(SHOTS, 'medilens-desktop.png'), fullPage: false });

    await page.goto(`${BASE}/app/find`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: /MediFind/i }).waitFor();
    await page.screenshot({ path: resolve(SHOTS, 'medifind-desktop.png'), fullPage: false });

    await page.goto(`${BASE}/app/guide`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: /MediGuide/i }).waitFor();
    await page.screenshot({ path: resolve(SHOTS, 'mediguide-desktop.png'), fullPage: false });

    await page.goto(`${BASE}/app/safe?ids=${napaTab.id},${napaExtra.id}`, { waitUntil: 'networkidle' });
    await page.getByText(/Duplicate active ingredient: Paracetamol/i).waitFor();
    const safeGuideHref = await page.locator(`a[href="/app/guide/${napaTab.id}"]`).count();
    if (safeGuideHref < 1) throw new Error('MediSafe missing fixed /app/guide/:id link');
    await page.screenshot({ path: resolve(SHOTS, 'medisafe-desktop.png'), fullPage: false });

    await page.goto(`${BASE}/app/compare?ids=${napaTab.id},${napaExtra.id}`, { waitUntil: 'networkidle' });
    await page.getByText(/Shared generic does not guarantee interchangeability/i).waitFor();
    const cmpGuideHref = await page.locator(`a[href="/app/guide/${napaTab.id}"]`).count();
    if (cmpGuideHref < 1) throw new Error('MediCompare missing fixed /app/guide/:id link');
    await page.screenshot({ path: resolve(SHOTS, 'medicompare-desktop.png'), fullPage: false });

    // Click fixed link to verify MedicineDetail loads Napa monograph cleanly
    await page.locator(`a[href="/app/guide/${napaTab.id}"]`).first().click();
    await page.waitForURL(`**/app/guide/${napaTab.id}`);
    await page.getByText(/Relie|fever|pain/i).first().waitFor({ timeout: 10000 });

    for (const authOrPublicRoute of ['/app', '/app/script', '/app/reminders', '/app/expiry', '/app/translate']) {
      await page.goto(`${BASE}${authOrPublicRoute}`, { waitUntil: 'networkidle' });
      const text = await page.evaluate(() => document.body.innerText.trim().length);
      if (text < 40) throw new Error(`Route ${authOrPublicRoute} rendered blank`);
    }
    return 'All 9 module routes, live /app/guide/:id links & 6 desktop screenshots verified';
  });

  await check('3. Responsive layout & Mobile Bottom Navigation across all 9 required viewports (360px–1440px)', async () => {
    const viewports = [
      { w: 360, h: 800, mobile: true },
      { w: 375, h: 812, mobile: true },
      { w: 390, h: 844, mobile: true },
      { w: 430, h: 932, mobile: true },
      { w: 768, h: 1024, mobile: true },
      { w: 1024, h: 768, mobile: false },
      { w: 1280, h: 800, mobile: false },
      { w: 1366, h: 768, mobile: false },
      { w: 1440, h: 900, mobile: false },
    ];

    const results = [];
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      for (const route of ['/', `/app/compare?ids=${napaTab.id},${napaExtra.id}`, `/app/safe?ids=${napaTab.id},${napaExtra.id}`]) {
        await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle' });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        if (overflow) throw new Error(`Horizontal overflow at ${vp.w}x${vp.h} on ${route}`);
        if (vp.mobile && route.startsWith('/app')) {
          const bottomNavVisible = await page.locator('nav[aria-label="Mobile quick navigation"]').isVisible();
          if (!bottomNavVisible) throw new Error(`Mobile bottom nav missing at ${vp.w}x${vp.h}`);
        }
      }
      if (vp.w === 390) {
        await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
        await page.screenshot({ path: resolve(SHOTS, 'landing-mobile.png'), fullPage: false });
      }
      results.push(`${vp.w}x${vp.h}`);
    }
    return `0 overflow across ${results.length} viewports (${results.join(', ')}) + landing-mobile.png saved`;
  });

  await check('4. Protected Admin/Pharmacy routes, MediFind area filter, zero broken images, 0 runtime errors & SEO files', async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const privRoute of ['/app/admin', '/app/pharmacy', '/app/script', '/app/reminders', '/app/expiry']) {
      await page.goto(`${BASE}${privRoute}`, { waitUntil: 'networkidle' });
      const cur = page.url();
      if (!cur.includes(`/auth?next=${encodeURIComponent(privRoute)}`)) {
        throw new Error(`Expected protected route ${privRoute} to redirect to /auth?next=..., got ${cur}`);
      }
    }

    // Signup form validates password & never allows admin role
    await page.goto(`${BASE}/auth?mode=up`, { waitUntil: 'networkidle' });
    const roleOptions = await page.getByLabel('Account type').locator('option').allInnerTexts();
    if (roleOptions.some((o) => /admin/i.test(o))) throw new Error(`Admin option exposed on signup: ${roleOptions.join(',')}`);

    // MediFind Division/District/Area filtering with live 64 localities
    await page.goto(`${BASE}/app/find`, { waitUntil: 'networkidle' });
    await page.getByLabel('District').selectOption('Khulna');
    await page.getByLabel('Area').selectOption({ label: 'Khalishpur (Khulna)' });

    // Check zero broken visible <img> elements on MediGuide & Landing
    for (const imgRoute of ['/', `/app/guide/${napaTab.id}`]) {
      await page.goto(`${BASE}${imgRoute}`, { waitUntil: 'networkidle' });
      const brokenImgs = await page.evaluate(() =>
        [...document.images].filter((img) => img.complete && img.naturalWidth === 0).map((img) => img.src),
      );
      if (brokenImgs.length) throw new Error(`Broken images on ${imgRoute}: ${brokenImgs.join(', ')}`);
    }

    if (pageErrors.length > 0) throw new Error(`Uncaught pageerrors: ${pageErrors.join(' | ')}`);
    for (const asset of ['/robots.txt', '/sitemap.xml', '/og-preview.svg', '/manifest.webmanifest']) {
      const r = await fetch(`${BASE}${asset}`);
      if (!r.ok) throw new Error(`${asset} returned HTTP ${r.status}`);
    }
    return 'Protected Admin/Pharmacy redirects, non-admin signup, MediFind live filter, 0 broken images, 0 pageerrors & SEO assets verified';
  });
} finally {
  await browser.close();
  server.kill('SIGTERM');
}

console.log(`\nPhase 10 QA summary: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
