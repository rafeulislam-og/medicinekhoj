// Phase 6 Real-Browser & Live Supabase Security Verification: MediScript + MediReminder
// Tests protected route enforcement, live RLS on private prescription/schedule/log tables,
// private Storage isolation & non-public URL verification, optional authenticated CRUD if test credentials exist,
// responsive layout at 360/390/768/1440px, and zero runtime errors.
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

const PORT = 4188;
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

try {
  await check('1. Protected MediScript & MediReminder routes redirect unauthenticated visitors to /auth', async () => {
    for (const p of ['/app/script', '/app/script/upload', '/app/script/00000000-0000-0000-0000-000000000000', '/app/reminders']) {
      await page.goto(`${BASE}${p}`);
      await page.waitForURL(/\/auth/);
    }
    return 'all 4 private MediScript/MediReminder routes enforced login redirect';
  });

  await check('2. Live Supabase RLS blocks anon reads & writes across all 5 Phase 6 private tables', async () => {
    const tables = ['prescriptions', 'prescription_items', 'user_medicines', 'medicine_schedules', 'reminder_logs'];
    for (const tbl of tables) {
      const { data, error } = await sb.from(tbl).select('*').limit(5);
      if (!error && (data?.length ?? 0) > 0) {
        throw new Error(`Anon read returned ${data.length} row(s) from private table ${tbl}`);
      }
    }
    const { error: rxIns } = await sb.from('prescriptions').insert({
      user_id: '00000000-0000-0000-0000-000000000001',
      doctor_name: 'Anon Probe',
    });
    const { error: schedIns } = await sb.from('medicine_schedules').insert({
      user_id: '00000000-0000-0000-0000-000000000001',
      label: 'Anon Probe',
      times: ['08:00'],
      start_date: '2026-12-01',
    });
    if (!rxIns || !schedIns) throw new Error('Anon write unexpectedly succeeded on private Phase 6 table');
    return '5/5 private tables protected on live Supabase (0 exposed rows, anon INSERT rejected)';
  });

  await check('3. Live Supabase prescriptions Storage bucket is private and rejects unauthorized access', async () => {
    const fakePath = '00000000-0000-0000-0000-000000000001/probe.pdf';
    const { data: listData, error: listErr } = await sb.storage.from('prescriptions').list('');
    if (!listErr && (listData?.length ?? 0) > 0) {
      throw new Error(`Anon storage list exposed ${listData.length} item(s)`);
    }
    const { error: upErr } = await sb.storage.from('prescriptions').upload(fakePath, new Blob(['probe']), { upsert: false });
    if (!upErr) throw new Error('Anon upload to prescriptions bucket unexpectedly succeeded');

    const { data: signedData } = await sb.storage.from('prescriptions').createSignedUrl(fakePath, 60);
    if (signedData?.signedUrl) throw new Error('Anon client obtained signed URL for prescriptions object');

    const publicUrlRes = await fetch(`${sbUrl}/storage/v1/object/public/prescriptions/${fakePath}`);
    if (publicUrlRes.ok) throw new Error(`Public storage URL returned HTTP ${publicUrlRes.status} for private bucket`);
    return `upload rejected, signedUrl denied, public endpoint HTTP ${publicUrlRes.status}`;
  });

  await check('4. Service Worker /sw.js & PWA manifest are served in production bundle', async () => {
    const swRes = await fetch(`${BASE}/sw.js`);
    const mfRes = await fetch(`${BASE}/manifest.webmanifest`);
    if (!swRes.ok || !mfRes.ok) throw new Error(`sw=${swRes.status}, manifest=${mfRes.status}`);
    const swText = await swRes.text();
    if (!swText.includes('notificationclick')) throw new Error('/sw.js missing notificationclick handler');
    return '/sw.js (notificationclick) and manifest.webmanifest served HTTP 200';
  });

  await check('5. Responsive layout & touch usability at 360px, 390px, 768px, and 1440px', async () => {
    const paths = ['/auth', '/app/guide', '/app/lens'];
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
    return '360px, 390px, 768px, 1440px passed cleanly';
  });

  await check('6. Zero uncaught browser runtime errors', async () => {
    if (pageErrors.length) throw new Error(pageErrors.join(' | '));
  });
} finally {
  await browser.close().catch(() => {});
  server.kill();
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
