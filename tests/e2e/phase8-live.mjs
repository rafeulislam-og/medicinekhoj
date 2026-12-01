// Phase 8 Real-Browser & Live Supabase Security Verification: MediTranslate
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

const PORT = 4190;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'mk-p8-'));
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

async function makeLeafletImage(filename, { lines, blurPx = 0, lowContrast = false }) {
  const dataUrl = await page.evaluate(
    ({ lines: ls, blurPx: bp, lowContrast: lc }) => {
      const w = 1000;
      const h = 680;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = lc ? '#8c8f92' : '#ffffff';
      g.fillRect(0, 0, w, h);
      g.save();
      if (bp) g.filter = `blur(${bp}px)`;
      g.fillStyle = lc ? '#86898c' : '#08121f';
      let y = 75;
      ls.forEach((line, idx) => {
        g.font = idx === 0 ? 'bold 42px Arial' : '32px Arial';
        g.fillText(line, 40, y);
        y += 66;
      });
      g.restore();
      return c.toDataURL('image/png');
    },
    { lines, blurPx, lowContrast },
  );
  const p = join(tmp, filename);
  writeFileSync(p, Buffer.from(dataUrl.split(',')[1], 'base64'));
  return p;
}

try {
  await check('1. MediTranslate English leaflet image OCR extracts all clinical sections cleanly', async () => {
    await page.goto(`${BASE}/app/translate`);
    await page.getByLabel('OCR language').selectOption('eng');
    const img = await makeLeafletImage('en-leaflet.png', {
      lines: [
        'Napa 500 mg Tablet',
        'Active ingredient: Paracetamol 500 mg',
        'Uses: Relief of fever and mild pain',
        'Instructions: Follow physician advice',
        'Warnings: Overdose causes liver injury',
        'Side effects: Rare skin rash',
        'Contraindications: Severe hepatic impairment',
        'Storage: Store below 30 C',
        'Manufactured by Beximco Pharmaceuticals Ltd.',
      ],
    });
    await page.locator('input[type="file"]').nth(1).setInputFiles(img);
    await page.getByText('Structured leaflet sections').waitFor({ timeout: 45000 });
    await page.getByText('Active ingredients').first().waitFor();
    await page.getByText('Contraindications').first().waitFor();
    await page.getByText('Storage instructions').first().waitFor();
    return 'sharp English leaflet OCR extracted structured clinical sections into OCR Review';
  });

  await check('2. Blurry image warning, empty OCR fallback & invalid spoofed file rejection work cleanly', async () => {
    await page.getByRole('tab', { name: /1\. Upload/i }).click();

    const bad = join(tmp, 'spoof.jpg');
    writeFileSync(bad, 'MZ-fake');
    await page.locator('input[type="file"]').nth(1).setInputFiles(bad);
    await page.getByText(/Unsupported file/i).waitFor();

    const blank = await makeLeafletImage('blank.png', { lines: [''] });
    await page.locator('input[type="file"]').nth(1).setInputFiles(blank);
    await page.getByText(/no readable text/i).waitFor({ timeout: 30000 });

    const blurry = await makeLeafletImage('blurry-leaflet.png', {
      blurPx: 16,
      lowContrast: true,
      lines: ['Napa 500 mg', 'Warnings liver injury'],
    });
    await page.locator('input[type="file"]').nth(1).setInputFiles(blurry);
    await page.getByText(/Low clarity/i).waitFor({ timeout: 30000 });
    return 'spoof rejected, blank OCR handled, and blurry clarity badge triggered';
  });

  await check('3. Protected /app/translate/:id route redirects to /auth & live medicine_translations RLS blocks anon', async () => {
    await page.goto(`${BASE}/app/translate/00000000-0000-0000-0000-000000000000`);
    await page.waitForURL(/\/auth/);

    const { data, error } = await sb.from('medicine_translations').select('*').limit(5);
    if (!error && (data?.length ?? 0) > 0) throw new Error(`Leaked ${data.length} private translation(s)`);
    const { error: insErr } = await sb.from('medicine_translations').insert({
      user_id: '00000000-0000-0000-0000-000000000001',
      source_text: 'x',
      translated_text: 'y',
    });
    if (!insErr) throw new Error('Anon insert into medicine_translations succeeded!');
    return '/app/translate/:id redirected cleanly and live RLS blocked anon access';
  });

  await check('4. Responsive layout & >=44px touch targets at 360px, 390px, 768px, and 1440px', async () => {
    for (const w of [360, 390, 768, 1440]) {
      await page.setViewportSize({ width: w, height: 844 });
      await page.goto(`${BASE}/app/translate`, { waitUntil: 'domcontentloaded' });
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
      if (m.sw > m.cw + 1) throw new Error(`Horizontal overflow at ${w}px (${m.sw} > ${m.cw})`);
      if (m.small > 0) throw new Error(`${m.small} control(s) < 44px at ${w}px`);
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
