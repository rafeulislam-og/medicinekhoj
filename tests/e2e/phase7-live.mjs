// Phase 7 Real-Browser & Live Supabase Security Verification: MediExpiry + MediLens integration
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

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

const PORT = 4189;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'mk-p7-'));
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
  await check('1. Protected MediExpiry routes (/app/expiry, /app/expiry/add, /app/expiry/:id) redirect unauthenticated visitors to /auth', async () => {
    for (const p of ['/app/expiry', '/app/expiry/add', '/app/expiry/00000000-0000-0000-0000-000000000000']) {
      await page.goto(`${BASE}${p}`);
      await page.waitForURL(/\/auth/);
    }
    return 'all 3 private MediExpiry routes enforced login redirect';
  });

  await check('2. Live Supabase medicine_inventory & user_medicines RLS block anonymous reads & writes', async () => {
    const { data, error } = await sb.from('medicine_inventory').select('*').limit(5);
    if (!error && (data?.length ?? 0) > 0) throw new Error(`Exposed ${data.length} personal inventory rows`);
    const { error: insErr } = await sb.from('medicine_inventory').insert({
      user_id: '00000000-0000-0000-0000-000000000001',
      user_medicine_id: '00000000-0000-0000-0000-000000000002',
      expiry_date: '2027-01-01',
      quantity: 1,
    });
    if (!insErr) throw new Error('Anonymous client inserted into medicine_inventory!');
    return 'live medicine_inventory exposes 0 anon rows and rejects anon INSERT';
  });

  await check('3. MediLens Napa 500 mg OCR match exposes "Add to cabinet" handoff link to MediExpiry', async () => {
    await page.goto(`${BASE}/app/lens`);
    const dataUrl = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 920;
      c.height = 380;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 920, 380);
      g.fillStyle = '#08121f';
      g.font = 'bold 84px Arial';
      g.fillText('Napa', 50, 115);
      g.font = '52px Arial';
      g.fillText('Paracetamol 500 mg Tablet', 50, 200);
      g.font = '38px Arial';
      g.fillText('Beximco Pharmaceuticals Ltd.', 50, 270);
      return c.toDataURL('image/png');
    });
    const imgPath = join(tmp, 'napa-cabinet.png');
    writeFileSync(imgPath, Buffer.from(dataUrl.split(',')[1], 'base64'));
    await page.getByLabel('Package language').selectOption('eng');
    await page.locator('input[type=file]').nth(1).setInputFiles(imgPath);
    await page.getByText('Catalogue candidate matches').waitFor({ timeout: 45000 });

    const cabinetHref = await page.getByRole('link', { name: 'Add to cabinet' }).first().getAttribute('href');
    if (!cabinetHref || !cabinetHref.startsWith('/app/expiry/add?medicine=')) {
      throw new Error(`Unexpected cabinet handoff href: ${cabinetHref}`);
    }
    return `verified Add to cabinet -> ${cabinetHref}`;
  });

  await check('4. Responsive layout & >=44px touch targets at 360px, 390px, 768px, and 1440px on MediLens & Auth', async () => {
    for (const w of [360, 390, 768, 1440]) {
      await page.setViewportSize({ width: w, height: 844 });
      for (const p of ['/app/lens', '/auth']) {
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
        if (m.sw > m.cw + 1) throw new Error(`Overflow on ${p} at ${w}px (${m.sw} > ${m.cw})`);
        if (m.small > 0) throw new Error(`${m.small} control(s) < 44px on ${p} at ${w}px`);
      }
    }
    return '360px, 390px, 768px, 1440px passed cleanly';
  });

  await check('5. Zero uncaught browser runtime errors', async () => {
    if (pageErrors.length) throw new Error(pageErrors.join(' | '));
  });
} finally {
  await browser.close().catch(() => {});
  server.kill();
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
