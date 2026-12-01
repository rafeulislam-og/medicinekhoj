// Live MediLens OCR.space Edge Function + Browser E2E Verification
// Verifies deployed `medilens-ocr` health, English + Bengali OCR on Napa, Ace, Seclo, Alatrol,
// zero direct frontend calls to OCR.space, low-confidence handling, manual edit + catalogue match,
// and automatic Tesseract.js fallback on HTTP 429 quota, 504 timeout, and 502 API failures.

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
const sbUrl = process.env.VITE_SUPABASE_URL?.trim();
const sbKey = (process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY)?.trim();
if (!sbUrl || !sbKey) {
  console.error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY');
  process.exit(1);
}

const PORT = 4198;
const BASE = `http://127.0.0.1:${PORT}`;
let passed = 0;
let failed = 0;
const results = [];

async function check(name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    const ms = Date.now() - t0;
    passed++;
    results.push({ name, status: 'PASS', detail: detail || '', ms });
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''} (${ms}ms)`);
  } catch (e) {
    const ms = Date.now() - t0;
    const msg = String(e?.message ?? e).split('\n').slice(0, 6).join(' | ');
    failed++;
    results.push({ name, status: 'FAIL', detail: msg, ms });
    console.error(`FAIL  ${name}\n      ${msg}`);
  }
}

async function renderPackagePng(page, cfg) {
  const dataUrl = await page.evaluate(async (opts) => {
    await document.fonts.ready;
    const c = document.createElement('canvas');
    c.width = 1280;
    c.height = 680;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);

    ctx.save();
    if (opts.blurPx) ctx.filter = `blur(${opts.blurPx}px)`;
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(40, 40, 1200, 600);
    ctx.strokeStyle = opts.accent || '#0b5d45';
    ctx.lineWidth = 8;
    ctx.strokeRect(44, 44, 1192, 592);
    ctx.fillStyle = opts.accent || '#0b5d45';
    ctx.fillRect(44, 44, 1192, 74);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px "Plus Jakarta Sans Variable", Arial, sans-serif';
    ctx.fillText('BANGLADESH PHARMACEUTICALS', 84, 92);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 84px "Plus Jakarta Sans Variable", "Noto Sans Bengali", Arial, sans-serif';
    ctx.fillText(opts.headline, 84, 235);

    if (opts.banglaLine) {
      ctx.fillStyle = '#0b5d45';
      ctx.font = 'bold 54px "Noto Sans Bengali", Arial, sans-serif';
      ctx.fillText(opts.banglaLine, 84, 320);
    }

    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 42px "Plus Jakarta Sans Variable", Arial, sans-serif';
    ctx.fillText(`${opts.generic} ${opts.strength}`, 84, 415);

    ctx.fillStyle = '#334155';
    ctx.font = '36px "Plus Jakarta Sans Variable", Arial, sans-serif';
    ctx.fillText(opts.dosageForm, 84, 485);

    ctx.fillStyle = '#0f172a';
    ctx.font = '32px "Plus Jakarta Sans Variable", Arial, sans-serif';
    ctx.fillText(opts.manufacturer, 84, 565);
    ctx.restore();
    return c.toDataURL('image/png');
  }, cfg);
  return Buffer.from(dataUrl.split(',')[1], 'base64');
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
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(35000);

const pageErrors = [];
const directOcrSpaceCalls = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('request', (req) => {
  if (/ocr\.space/i.test(req.url())) directOcrSpaceCalls.push(req.url());
});

try {
  // 1. Edge Function health check
  await check('1. Edge Function deployment & OCR_SPACE_API_KEY configuration check', async () => {
    const res = await fetch(`${sbUrl}/functions/v1/medilens-ocr`, {
      headers: { apikey: sbKey },
      signal: AbortSignal.timeout(12000),
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    if (!res.ok || !json?.ok || !json?.configured) {
      throw new Error(`HTTP ${res.status}: ${text}`);
    }
    return `HTTP ${res.status}; configured=${json.configured}; languages=${(json.supportedLanguages || []).join(',')}`;
  });

  // Verify starter meds exist
  const { data: meds, error: medErr } = await sb.from('medicines').select('id,brand_name,strength');
  if (medErr || !meds?.length) throw new Error(medErr?.message || 'Catalogue empty');

  await page.goto(`${BASE}/app/lens`, { waitUntil: 'networkidle' });

  const packages = [
    {
      name: 'Napa (English + Bangla)',
      langValue: 'eng+ben',
      headline: 'Napa',
      banglaLine: 'নাপা ৫০০ মি.গ্রা.',
      generic: 'Paracetamol BP',
      strength: '500 mg',
      dosageForm: 'Tablet',
      manufacturer: 'Beximco Pharmaceuticals Ltd.',
      expectMatch: /Napa/i,
      accent: '#0b5d45',
    },
    {
      name: 'Ace (English + Bangla)',
      langValue: 'eng+ben',
      headline: 'Ace',
      banglaLine: 'এইস ৫০০ মি.গ্রা.',
      generic: 'Paracetamol',
      strength: '500 mg',
      dosageForm: 'Tablet',
      manufacturer: 'Square Pharmaceuticals PLC',
      expectMatch: /Ace/i,
      accent: '#047857',
    },
    {
      name: 'Seclo (English + Bangla)',
      langValue: 'eng+ben',
      headline: 'Seclo',
      banglaLine: 'সেকলো ২০ মি.গ্রা.',
      generic: 'Omeprazole BP',
      strength: '20 mg',
      dosageForm: 'Capsule',
      manufacturer: 'Square Pharmaceuticals PLC',
      expectMatch: /Seclo/i,
      accent: '#0369a1',
    },
    {
      name: 'Alatrol (English + Bangla)',
      langValue: 'eng+ben',
      headline: 'Alatrol',
      banglaLine: 'অ্যালাট্রল ১০ মি.গ্রা.',
      generic: 'Cetirizine Dihydrochloride',
      strength: '10 mg',
      dosageForm: 'Tablet',
      manufacturer: 'Square Pharmaceuticals PLC',
      expectMatch: /Alatrol/i,
      accent: '#7c3aed',
    },
    {
      name: 'Napa (Bangla-only mode)',
      langValue: 'ben',
      headline: 'নাপা ট্যাবলেট',
      banglaLine: 'প্যারাসিটামল ৫০০ মি.গ্রা.',
      generic: 'বেক্সিমকো ফার্মাসিউটিক্যালস',
      strength: '',
      dosageForm: '',
      manufacturer: '',
      expectMatch: /Napa/i,
      accent: '#065f46',
    },
  ];

  // 2. Test live Edge Function OCR across Napa, Ace, Seclo, Alatrol (EN + BN)
  const uploadInput = page.locator('input[type="file"]:not([capture])');
  const langSelect = page.getByLabel('Package language');

  for (let i = 0; i < packages.length; i++) {
    const pkg = packages[i];
    await check(`2.${i + 1} Live Edge OCR (${pkg.name})`, async () => {
      await langSelect.selectOption(pkg.langValue);
      const png = await renderPackagePng(page, pkg);

      const edgePromise = page.waitForResponse(
        (r) => r.url().includes('/functions/v1/medilens-ocr') && r.request().method() === 'POST',
        { timeout: 30000 },
      );

      await uploadInput.setInputFiles({
        name: `pkg-${i}.png`,
        mimeType: 'image/png',
        buffer: png,
      });

      const edgeResp = await edgePromise;
      const edgeJson = await edgeResp.json();
      if (!edgeResp.ok() || !edgeJson?.ok) {
        throw new Error(`Edge HTTP ${edgeResp.status()}: ${JSON.stringify(edgeJson)}`);
      }

      await page.locator('#medilens-ocr-text').waitFor({ timeout: 15000 });
      await page.locator('span', { hasText: /Cloud Edge ·/i }).first().waitFor({ timeout: 5000 });
      await page.getByRole('link', { name: 'View Match' }).first().waitFor({ timeout: 10000 });
      const extractedText = await page.locator('#medilens-ocr-text').inputValue();
      const cardsText = await page.getByText(/Catalogue candidate matches/i).locator('../..').innerText();
      if (!pkg.expectMatch.test(cardsText)) {
        throw new Error(`Expected ${pkg.expectMatch} in matches, got: ${cardsText.slice(0, 180)}`);
      }
      return `Edge ${edgeJson.engine} (${edgeJson.ocrLanguageParam}, ${edgeJson.processingMs ?? '?'}ms) text="${extractedText.replace(/\s+/g, ' ').slice(0, 80)}" -> matched`;
    });
  }

  // 3. Low-confidence blurry scan + manual edit -> Search Catalogue
  await check('3. Blurry low-confidence warning & manual text correction -> live catalogue match', async () => {
    await langSelect.selectOption('eng');
    const blurry = await renderPackagePng(page, {
      headline: 'Napa',
      generic: 'Paracetamol',
      strength: '500 mg',
      dosageForm: 'Tablet',
      manufacturer: 'Beximco Pharmaceuticals',
      blurPx: 10,
    });
    await uploadInput.setInputFiles({ name: 'blurry-napa.png', mimeType: 'image/png', buffer: blurry });
    await page.getByText(/Low clarity/i).waitFor({ timeout: 30000 });
    await page.locator('#medilens-ocr-text').waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Edit Extracted Text' }).click();
    await page.locator('#medilens-ocr-text').fill('Sergel Esomeprazole 20 mg Capsule');
    await page.getByRole('button', { name: 'Search Catalogue' }).click();
    await page.getByText(/Sergel/i).first().waitFor({ timeout: 10000 });
    return 'Low clarity flagged and manual edit matched Sergel';
  });

  // 4. Quota limit (429), timeout (504), upstream failure (502) -> automatic Tesseract.js fallback
  for (const sim of [
    { status: 429, code: 'OCR_QUOTA_EXCEEDED', err: 'Quota limit simulated', expectNotice: /quota limit reached/i },
    { status: 504, code: 'OCR_TIMEOUT', err: 'Timeout simulated', expectNotice: /timed out/i },
    { status: 502, code: 'OCR_UPSTREAM_ERROR', err: 'Upstream error simulated', expectNotice: /switched to browser Tesseract\.js fallback/i },
  ]) {
    await check(`4. Fallback to Tesseract.js on Edge HTTP ${sim.status} (${sim.code})`, async () => {
      await page.route('**/functions/v1/medilens-ocr', async (route) => {
        if (route.request().method() === 'POST') {
          await route.fulfill({
            status: sim.status,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, code: sim.code, error: sim.err }),
          });
        } else {
          await route.continue();
        }
      });

      const crisp = await renderPackagePng(page, {
        headline: 'Seclo',
        generic: 'Omeprazole BP',
        strength: '20 mg',
        dosageForm: 'Capsule',
        manufacturer: 'Square Pharmaceuticals PLC',
      });
      await langSelect.selectOption('eng');
      await uploadInput.setInputFiles({ name: `fallback-${sim.status}.png`, mimeType: 'image/png', buffer: crisp });

      await page.getByText(/Offline OCR fallback active/i).waitFor({ timeout: 45000 });
      await page.getByText(sim.expectNotice).waitFor({ timeout: 5000 });
      await page.locator('span', { hasText: /Browser Fallback ·/i }).first().waitFor({ timeout: 5000 });
      await page.getByText(/Seclo/i).first().waitFor({ timeout: 10000 });
      await page.unroute('**/functions/v1/medilens-ocr');
      return `HTTP ${sim.status} recovered via browser Tesseract.js and matched Seclo`;
    });
  }

  // 5. Security assertions
  await check('5. Zero direct browser requests to ocr.space & zero page errors', async () => {
    if (directOcrSpaceCalls.length > 0) {
      throw new Error(`Direct ocr.space requests observed: ${directOcrSpaceCalls.join(', ')}`);
    }
    if (pageErrors.length > 0) {
      throw new Error(`Page errors: ${pageErrors.join(' | ')}`);
    }
    return '0 direct ocr.space calls; 0 uncaught page errors';
  });
} finally {
  await browser.close();
  server.kill();
}

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
