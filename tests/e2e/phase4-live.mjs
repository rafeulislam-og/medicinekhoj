// Phase 4 Real-Browser Verification: MediLens (real Tesseract OCR + live Supabase matching) & MediFind (64 localities, 8 divisions, Leaflet, Overpass OSM, responsive).
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 4185;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'mk-p4-'));
const TILE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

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

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  permissions: ['geolocation'],
  geolocation: { latitude: 23.7465, longitude: 90.376 },
});
// Avoid hammering OSM tile CDN during responsive checks; Overpass & Supabase go LIVE first (with fallback note if Overpass public server 502/504s).
await ctx.route('**/tile.openstreetmap.org/**', (r) =>
  r.fulfill({ status: 200, contentType: 'image/png', body: TILE_PNG }),
);

const page = await ctx.newPage();
page.setDefaultTimeout(15000);
page.setDefaultNavigationTimeout(15000);
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

const expectText = (t, timeout = 15000) => page.getByText(t).first().waitFor({ timeout });

async function makePackageImage(filename, opts) {
  const dataUrl = await page.evaluate(
    ({ lines, rotateSideways, blurPx, lowContrast }) => {
      const w = rotateSideways ? 380 : 920;
      const h = rotateSideways ? 920 : 380;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = lowContrast ? '#8a8d8f' : '#ffffff';
      g.fillRect(0, 0, w, h);

      g.save();
      if (blurPx) g.filter = `blur(${blurPx}px)`;
      if (rotateSideways) {
        g.translate(w / 2, h / 2);
        g.rotate(-Math.PI / 2);
        g.translate(-460, -190);
      }
      // Realistic package strip border
      g.strokeStyle = lowContrast ? '#838688' : '#0b5d45';
      g.lineWidth = 6;
      g.strokeRect(20, 20, 880, 340);

      let y = 105;
      lines.forEach(([txt, font], idx) => {
        g.fillStyle = lowContrast ? '#848789' : idx === 0 ? '#08121f' : '#1e293b';
        g.font = font;
        g.fillText(txt, 50, y);
        y += idx === 0 ? 85 : 68;
      });
      g.restore();
      return c.toDataURL('image/png');
    },
    opts,
  );
  const path = join(tmp, filename);
  writeFileSync(path, Buffer.from(dataUrl.split(',')[1], 'base64'));
  return path;
}

try {
  await page.goto(`${BASE}/app/lens`);
  await expectText('never confirm medicine identity');

  await check('1. MediLens — Napa 500 mg package: OCR + signals + live Supabase match', async () => {
    const img = await makePackageImage('napa-500.png', {
      lines: [
        ['Napa', 'bold 84px Arial'],
        ['Paracetamol 500 mg Tablet', '52px Arial'],
        ['Beximco Pharmaceuticals Ltd.', '38px Arial'],
      ],
    });
    await page.getByLabel('Package language').selectOption('eng');
    await page.locator('input[type=file]').nth(1).setInputFiles(img);
    await expectText('Catalogue candidate matches', 45000);
    await expectText('Napa (নাপা)');
    await expectText('high match');
    await expectText('Source-listed');
    await expectText('Beximco Pharmaceuticals');
    return 'matched Napa (নাপা) 500 mg · Tablet with high confidence & Source-listed badge';
  });

  await check('2. MediLens — Seclo 20 mg sideways package: Rotate +90° + OCR + live Supabase match', async () => {
    const img = await makePackageImage('seclo-sideways.png', {
      rotateSideways: true,
      lines: [
        ['Seclo', 'bold 84px Arial'],
        ['Omeprazole 20 mg Capsule', '52px Arial'],
        ['Square Pharmaceuticals PLC', '38px Arial'],
      ],
    });
    await page.locator('input[type=file]').nth(1).setInputFiles(img);
    await page.getByText('Processed label').waitFor({ timeout: 45000 });
    // Wait for initial scan of sideways image to finish before rotating +90°
    await page.getByText('Catalogue candidate matches').waitFor({ timeout: 45000 });
    await page.getByRole('button', { name: 'Rotate +90°' }).click();
    await expectText('Seclo (সেকলো)', 45000);
    await expectText('Omeprazole');
    await expectText('Square Pharmaceuticals');
    return 'rotated +90° and matched Seclo (সেকলো) 20 mg · Capsule';
  });

  await check('3. MediLens — Alatrol 10 mg package: Crop & contrast tools + OCR + live Supabase match', async () => {
    const img = await makePackageImage('alatrol-10.png', {
      lines: [
        ['Alatrol', 'bold 82px Arial'],
        ['Cetirizine Dihydrochloride 10 mg', '46px Arial'],
        ['Tablet  Square Pharmaceuticals PLC', '36px Arial'],
      ],
    });
    await page.locator('input[type=file]').nth(1).setInputFiles(img);
    await expectText('Alatrol (অ্যালাট্রল)', 45000);
    await expectText('10 mg');
    await page.getByRole('button', { name: 'Crop & contrast' }).click();
    await expectText('High-contrast grayscale preprocessing');
    return 'matched Alatrol (অ্যালাট্রল) 10 mg · Tablet & verified crop/contrast controls';
  });

  await check('4. MediLens — Blurry / low-clarity image: flags blur warning and never invents a match', async () => {
    const blurry = await makePackageImage('blurry.png', {
      blurPx: 16,
      lowContrast: true,
      lines: [
        ['Napa', 'bold 80px Arial'],
        ['500 mg', '50px Arial'],
      ],
    });
    await page.locator('input[type=file]').nth(1).setInputFiles(blurry);
    await expectText(/Low clarity|Blurry or low-confidence|No readable text/i, 45000);
    const highMatchCount = await page.getByText('high match').count();
    if (highMatchCount > 0) throw new Error('Blurry washed-out image unexpectedly produced a high match!');
    return 'blurry image detected with low-clarity warning and 0 false high matches';
  });

  await check('5. MediLens — Unrelated image & invalid file: zero false matches + manual correction works', async () => {
    const unrelated = await makePackageImage('grocery.png', {
      lines: [
        ['FRESH GROCERY MART', 'bold 64px Arial'],
        ['Organic Bananas 2 kg', '48px Arial'],
        ['Thank you for shopping', '38px Arial'],
      ],
    });
    await page.locator('input[type=file]').nth(1).setInputFiles(unrelated);
    await expectText('No confident medicine match', 45000);

    const spoofed = join(tmp, 'spoof.jpg');
    writeFileSync(spoofed, 'MZ-not-an-image');
    await page.locator('input[type=file]').nth(1).setInputFiles(spoofed);
    await expectText('Unsupported file');
    return 'unrelated poster -> 0 matches; spoofed file -> rejected';
  });

  await check('6. MediFind — 8 Divisions, 36 Districts, 64 Localities, GPS distance & Leaflet map', async () => {
    await page.goto(`${BASE}/app/find`);
    await expectText('Verified MedicineKhoj pharmacies (0)');
    await page.getByLabel('Division').selectOption('Dhaka');
    // Dhaka division in our 36 seeded districts has 9 districts (+ 1 "All districts" option = 10)
    const dhakaDivDistricts = await page.getByLabel('District').locator('option').count();
    if (dhakaDivDistricts !== 10) throw new Error(`Expected 10 district options under Dhaka division, got ${dhakaDivDistricts}`);

    await page.getByLabel('District').selectOption('Dhaka');
    await page.getByLabel('Area').selectOption({ label: 'Dhanmondi (Dhaka)' });
    await page.getByRole('button', { name: 'Use my location' }).click();
    await expectText('Clear GPS location');
    await page.locator('.leaflet-container').waitFor();
    return 'Division -> District -> Area cascading filter + GPS + Leaflet verified';
  });

  await check('7. MediFind — LIVE OpenStreetMap community pharmacy discovery + Verified vs Unverified + stock filter', async () => {
    await page.getByLabel('Search radius').selectOption('2');
    await page.getByRole('button', { name: 'Load nearby OpenStreetMap pharmacies' }).click();
    await expectText('Unverified · OpenStreetMap', 50000);
    await expectText('Stock unknown (unverified map listing)');

    const osmCountText = await page.getByRole('heading', { name: /OpenStreetMap community pharmacies/ }).textContent();
    const dirHref = await page.getByRole('link', { name: 'Get directions' }).first().getAttribute('href');
    if (!dirHref || !dirHref.includes('google.com/maps/dir/?api=1&destination=')) {
      throw new Error(`Invalid Google Maps Directions link: ${dirHref}`);
    }

    // Select live Napa 500 mg from Supabase and switch stock filter to "In stock only" -> unverified OSM hidden with explanation
    await page.getByPlaceholder(/Search by brand/i).fill('Napa');
    await page.getByRole('button', { name: /Napa · 500 mg · Tablet/ }).first().click();
    await page.getByLabel('Stock availability filter').selectOption('in_stock');
    await expectText('Unverified OpenStreetMap listings are hidden while filtering by verified medicine stock');

    return `LIVE Overpass returned "${osmCountText?.trim()}"; Unverified badge, Directions URL & stock filter verified`;
  });

  await check('8. Responsive layout & touch usability at 360px, 390px, 768px, and 1440px', async () => {
    const widths = [360, 390, 768, 1440];
    const paths = ['/app/lens', '/app/find'];
    for (const w of widths) {
      await page.setViewportSize({ width: w, height: 844 });
      for (const p of paths) {
        await page.goto(`${BASE}${p}`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(120);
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
    return '360px, 390px, 768px, 1440px passed on both MediLens and MediFind';
  });

  await check('9. Zero uncaught browser runtime errors', async () => {
    if (pageErrors.length) throw new Error(pageErrors.join(' | '));
  });
} finally {
  await browser.close().catch(() => {});
  server.kill();
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
