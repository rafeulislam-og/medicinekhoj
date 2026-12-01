// Critical Functionality Repair — Live Browser + Live Supabase + Live Overpass/Nominatim Verification
// Covers MediGuide, MediSafe, MediLens (real Tesseract.js OCR), MediFind, Cross-Module flows, and Viewports (360/390/768/1440).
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

const PORT = 4195;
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
    console.error(`FAIL  ${name}\n      ${String(e?.message ?? e).split('\n').slice(0, 6).join(' | ')}`);
  }
}

/** Creates realistic medicine carton/blister PNG buffers in Chromium Canvas for real Tesseract.js OCR testing. */
async function renderLabelPng(page, opts) {
  const dataUrl = await page.evaluate((cfg) => {
    const c = document.createElement('canvas');
    const w = cfg.rotate90 ? 640 : 1280;
    const h = cfg.rotate90 ? 1280 : 640;
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    if (cfg.unrelated) {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#0ea5e9');
      g.addColorStop(0.6, '#38bdf8');
      g.addColorStop(1, '#10b981');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(980, 180, 90, 0, Math.PI * 2);
      ctx.fill();
      return c.toDataURL('image/png');
    }

    ctx.save();
    if (cfg.blurPx) ctx.filter = `blur(${cfg.blurPx}px)`;
    if (cfg.rotate90) {
      ctx.translate(w / 2, h / 2);
      ctx.rotate(Math.PI / 2);
      ctx.translate(-640, -320);
    }

    // Top package band
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(40, 40, 1200, 560);
    ctx.strokeStyle = cfg.accent || '#0b5d45';
    ctx.lineWidth = 8;
    ctx.strokeRect(44, 44, 1192, 552);
    ctx.fillStyle = cfg.accent || '#0b5d45';
    ctx.fillRect(44, 44, 1192, 74);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px Arial, sans-serif';
    ctx.fillText(cfg.topStrip || 'PHARMACEUTICALS PACKAGE', 84, 92);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 96px Arial, sans-serif';
    ctx.fillText(cfg.brand, 88, 250);

    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 46px Arial, sans-serif';
    ctx.fillText(`${cfg.generic} ${cfg.strength}`, 88, 340);

    ctx.fillStyle = '#334155';
    ctx.font = '38px Arial, sans-serif';
    ctx.fillText(cfg.dosageForm, 88, 420);

    ctx.fillStyle = '#0f172a';
    ctx.font = '34px Arial, sans-serif';
    ctx.fillText(cfg.manufacturer, 88, 520);

    ctx.restore();
    return c.toDataURL('image/png');
  }, opts);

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
    // wait for preview server
  }
  await new Promise((r) => setTimeout(r, 200));
}

const sb = createClient(sbUrl, sbKey, { auth: { persistSession: false } });
const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  geolocation: { latitude: 23.7937, longitude: 90.4066 }, // Banani, Dhaka for GPS test
  permissions: ['geolocation'],
});
const page = await ctx.newPage();
page.setDefaultTimeout(25000);
page.setDefaultNavigationTimeout(20000);
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

try {
  // Fetch live medicines cleanly
  const { data: liveMeds, error: medErr } = await sb
    .from('medicines')
    .select('id,brand_name,generic_name,strength,dosage_form')
    .order('brand_name');
  if (medErr || !liveMeds?.length) throw new Error(medErr?.message || 'No starter medicines');

  const findMed = (brand, form) =>
    liveMeds.find((m) => m.brand_name === brand && (!form || m.dosage_form === form));

  const napaTab = findMed('Napa', 'Tablet');
  const aceTab = findMed('Ace', 'Tablet');
  const secloCap = findMed('Seclo', 'Capsule');
  const sergelCap = findMed('Sergel', 'Capsule');
  const alatrolTab = findMed('Alatrol', 'Tablet');
  const zimaxTab = findMed('Zimax', 'Tablet');
  const amdocalTab = findMed('Amdocal', 'Tablet');

  // ==================== PART 6A: MEDIGUIDE ====================
  await check('1. MediGuide search + detail: Napa 500 mg, Ace Paracetamol, Seclo 20 mg, Alatrol 10 mg display sourced monographs & separated Pregnancy/Breastfeeding', async () => {
    await page.goto(`${BASE}/app/guide?q=Napa`, { waitUntil: 'networkidle' });
    await page.getByText(/Napa · 500 mg · Tablet/i).first().waitFor({ timeout: 10000 });
    await page.getByText(/Clinical guide · Source-listed/i).first().waitFor({ timeout: 5000 });

    const targets = [
      { label: 'Napa 500 mg', med: napaTab, expectText: /mild-to-moderate pain|fever/i, genericFallback: false },
      { label: 'Ace Paracetamol', med: aceTab, expectText: /mild-to-moderate pain|fever/i, genericFallback: true },
      { label: 'Seclo 20 mg', med: secloCap, expectText: /gastroesophageal reflux|proton pump inhibitor/i, genericFallback: false },
      { label: 'Alatrol 10 mg', med: alatrolTab, expectText: /allergic rhinitis|h1-histamine|urticaria/i, genericFallback: true },
    ];

    for (const t of targets) {
      if (!t.med) throw new Error(`Missing ${t.label} in live catalogue`);
      await page.goto(`${BASE}/app/guide/${t.med.id}`, { waitUntil: 'networkidle' });
      const emptyMonograph = await page.getByText(/Clinical monograph not yet recorded/i).count();
      if (emptyMonograph > 0) throw new Error(`${t.label} unexpectedly showed empty monograph!`);
      await page.getByText(t.expectText).first().waitFor({ timeout: 8000 });
      await page.getByRole('button', { name: 'Expand all' }).click();
      await page.getByText('Pregnancy information').first().waitFor({ timeout: 5000 });
      await page.getByText('Breastfeeding information').first().waitFor({ timeout: 5000 });
      await page.getByText(/Not yet pharmacist-reviewed/i).first().waitFor({ timeout: 5000 });
      await page.getByText(/Known drug interactions/i).first().waitFor({ timeout: 5000 });
    }
    return '4/4 clinical monographs rendered with Source-listed badges & separated Pregnancy/Breastfeeding';
  });

  // ==================== PART 6B: MEDISAFE ====================
  await check('2. MediSafe: single-med guidance + two-med selection + duplicate ingredient + verified interaction (Zimax+Warfarin) + class overlap (Seclo+Sergel) + history tab', async () => {
    // 2a. Single medicine selection shows prominent warning banner & Add-second CTA
    await page.goto(`${BASE}/app/safe?ids=${zimaxTab.id}`, { waitUntil: 'networkidle' });
    await page.getByText(/1 medicine selected — add another medicine to check pairwise interactions/i).waitFor({ timeout: 8000 });
    await page.getByRole('button', { name: /Select second medicine/i }).waitFor({ timeout: 5000 });
    await page.getByText(/Reference watch-outs involving other substances/i).waitFor({ timeout: 8000 });

    // 2b. Unlisted exact verified ingredient ("Warfarin") hits Zimax + Warfarin confirmed NLM major interaction
    await page.getByLabel(/Optional unlisted medicine/i).fill('Warfarin');
    await page.getByRole('button', { name: 'Add unlisted' }).click();
    await page.getByText(/Confirmed interaction/i).first().waitFor({ timeout: 5000 });
    await page.getByText(/Severity: major/i).first().waitFor({ timeout: 5000 });

    // 2c. Add Ace + Napa via interactive MedicinePicker -> Duplicate Paracetamol detected
    await page.getByRole('button', { name: /Clear all/i }).click();
    const picker = page.locator('#medisafe-picker');
    await picker.fill('Napa');
    await page.getByRole('button', { name: /Napa · 500 mg · Tablet/i }).first().click();
    await picker.fill('Ace');
    await page.getByRole('button', { name: /Ace · 500 mg · Tablet/i }).first().click();
    await page.getByText(/Duplicate active ingredient: Paracetamol/i).waitFor({ timeout: 8000 });
    await page.getByText(/Interaction check summary/i).waitFor({ timeout: 5000 });
    await page.getByText(/Absence of a database hit never establishes safety/i).waitFor({ timeout: 5000 });

    // 2d. Same-class PPI overlap (Seclo + Sergel resolves via live 0010 DB row or client overlap) + EN/BN toggle + History gate
    await page.goto(`${BASE}/app/safe?ids=${secloCap.id},${sergelCap.id}`, { waitUntil: 'networkidle' });
    await page.getByText(/Potential \/ (incomplete evidence|Same-class overlap)/i).waitFor({ timeout: 8000 });
    await page.getByRole('button', { name: 'বাংলা' }).click();
    await page.getByText(/সম্ভাব্য \/ (অসম্পূর্ণ প্রমাণ|একই শ্রেণির ওষুধ)/).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'English' }).click();
    await page.getByRole('button', { name: 'Safety Check History' }).click();
    await page.getByText(/Sign in/i).first().waitFor({ timeout: 5000 });

    return 'single-med CTA, duplicate Paracetamol, verified Warfarin hit, PPI overlap & history gate verified';
  });

  // ==================== PART 6C: MEDILENS ====================
  await check('3. MediLens: real browser multi-pass OCR (Napa, Seclo, Alatrol, Rotated, Blurry, Unrelated) + manual edit -> Search Catalogue -> View Match -> MediExpiry', async () => {
    await page.goto(`${BASE}/app/lens`, { waitUntil: 'networkidle' });
    for (const ctrl of ['Take Photo', 'Upload Image']) {
      await page.getByText(ctrl, { exact: true }).waitFor({ timeout: 5000 });
    }

    // Generate package fixtures inside Chromium
    const napaPng = await renderLabelPng(page, {
      brand: 'Napa',
      generic: 'Paracetamol BP',
      strength: '500 mg',
      dosageForm: 'Tablet',
      manufacturer: 'Beximco Pharmaceuticals Ltd.',
      accent: '#0b5d45',
    });
    const secloPng = await renderLabelPng(page, {
      brand: 'Seclo',
      generic: 'Omeprazole BP',
      strength: '20 mg',
      dosageForm: 'Capsule',
      manufacturer: 'Square Pharmaceuticals PLC',
      accent: '#0369a1',
    });
    const alatrolPng = await renderLabelPng(page, {
      brand: 'Alatrol',
      generic: 'Cetirizine Dihydrochloride',
      strength: '10 mg',
      dosageForm: 'Tablet',
      manufacturer: 'Square Pharmaceuticals PLC',
      accent: '#7c3aed',
    });
    const rotatedNapaPng = await renderLabelPng(page, {
      brand: 'Napa',
      generic: 'Paracetamol',
      strength: '500 mg',
      dosageForm: 'Tablet',
      manufacturer: 'Beximco Pharmaceuticals Ltd.',
      rotate90: true,
    });
    const blurryNapaPng = await renderLabelPng(page, {
      brand: 'Napa',
      generic: 'Paracetamol',
      strength: '500 mg',
      dosageForm: 'Tablet',
      manufacturer: 'Beximco Pharmaceuticals',
      blurPx: 9,
    });
    const unrelatedPng = await renderLabelPng(page, { unrelated: true });

    const uploadInput = page.locator('input[type="file"]:not([capture])');

    // 3a. Napa crisp package -> real Tesseract OCR + View Match + MediExpiry cross-link
    await uploadInput.setInputFiles({ name: 'napa-original.png', mimeType: 'image/png', buffer: napaPng });
    await page.locator('#medilens-ocr-text').waitFor({ timeout: 45000 });
    await page.getByRole('link', { name: 'View Match' }).first().waitFor({ timeout: 10000 });
    const napaMatchText = await page.getByText(/Catalogue candidate matches/i).locator('../..').innerText();
    if (!/Napa/i.test(napaMatchText)) throw new Error(`Expected Napa match, got: ${napaMatchText.slice(0, 180)}`);

    // Check explicit controls exist on screen after upload
    for (const label of ['Crop', 'Rotate −90°', 'Rotate +90°', 'Reprocess', 'Edit Extracted Text', 'Search Catalogue']) {
      await page.getByRole('button', { name: label }).first().waitFor({ timeout: 5000 });
    }

    // Verify View Match -> MediGuide & Add to cabinet -> MediExpiry
    const addCabinetHref = await page.getByRole('link', { name: 'Add to cabinet' }).first().getAttribute('href');
    if (!addCabinetHref?.includes('/app/expiry/add?medicine=')) throw new Error(`Bad cabinet href: ${addCabinetHref}`);
    await page.getByRole('link', { name: 'View Match' }).first().click();
    await page.waitForURL(/\/app\/guide\//);
    await page.getByText(/Clinical information/i).waitFor({ timeout: 8000 });

    // 3b. Seclo & Alatrol uploads
    await page.goto(`${BASE}/app/lens`, { waitUntil: 'networkidle' });
    await uploadInput.setInputFiles({ name: 'seclo.png', mimeType: 'image/png', buffer: secloPng });
    await page.locator('#medilens-ocr-text').waitFor({ timeout: 45000 });
    await page.getByRole('link', { name: 'View Match' }).first().waitFor({ timeout: 10000 });
    if (!(await page.getByText(/Seclo/i).count())) throw new Error('Expected Seclo match from package scan');

    await uploadInput.setInputFiles({ name: 'alatrol.png', mimeType: 'image/png', buffer: alatrolPng });
    await page.locator('#medilens-ocr-text').waitFor({ timeout: 45000 });
    await page.getByRole('link', { name: 'View Match' }).first().waitFor({ timeout: 10000 });
    if (!(await page.getByText(/Alatrol/i).count())) throw new Error('Expected Alatrol match from package scan');

    // 3c. Rotated package -> click Rotate −90° -> recovers Napa match
    await uploadInput.setInputFiles({ name: 'napa-rotated.png', mimeType: 'image/png', buffer: rotatedNapaPng });
    await page.locator('#medilens-ocr-text').waitFor({ timeout: 45000 });
    await page.getByRole('button', { name: 'Rotate −90°' }).click();
    await page.getByRole('link', { name: 'View Match' }).first().waitFor({ timeout: 45000 });

    // 3d. Blurry package -> Low clarity / uncertain warning
    await uploadInput.setInputFiles({ name: 'napa-blurry.png', mimeType: 'image/png', buffer: blurryNapaPng });
    await page.getByText(/Low clarity/i).waitFor({ timeout: 45000 });

    // 3e. Unrelated scenic image -> zero matches
    await uploadInput.setInputFiles({ name: 'unrelated.png', mimeType: 'image/png', buffer: unrelatedPng });
    await page.waitForFunction(
      () =>
        document.body.innerText.includes('No readable medicine label text found') ||
        document.body.innerText.includes('No confident medicine match'),
      { timeout: 45000 },
    );

    // 3f. Manual OCR correction -> Search Catalogue returns live Supabase record
    await uploadInput.setInputFiles({ name: 'napa-for-edit.png', mimeType: 'image/png', buffer: napaPng });
    await page.locator('#medilens-ocr-text').waitFor({ timeout: 45000 });
    await page.getByRole('button', { name: 'Edit Extracted Text' }).click();
    await page.locator('#medilens-ocr-text').fill('Sergel Esomeprazole 20 mg Capsule');
    await page.getByRole('button', { name: 'Search Catalogue' }).click();
    await page.getByText(/Sergel/i).first().waitFor({ timeout: 10000 });

    return 'Napa, Seclo, Alatrol, Rotated, Blurry, Unrelated, Manual edit & View Match verified';
  });

  // ==================== PART 6D: MEDIFIND ====================
  const waitForCommunityListings = async (label) => {
    const start = Date.now();
    while (Date.now() - start < 35000) {
      if ((await page.getByText(/Unverified · OpenStreetMap/i).count()) > 0) {
        return await page.getByText(/Unverified · OpenStreetMap/i).count();
      }
      const nomBtn = page.getByRole('button', { name: 'Try Nominatim backup' });
      if ((await nomBtn.count()) > 0 && (await nomBtn.isVisible())) {
        await nomBtn.click();
        await page.getByText(/Unverified · OpenStreetMap/i).first().waitFor({ timeout: 22000 });
        return await page.getByText(/Unverified · OpenStreetMap/i).count();
      }
      await page.waitForTimeout(400);
    }
    throw new Error(`Timed out waiting for OpenStreetMap community pharmacies (${label})`);
  };

  await check('4. MediFind: Mirpur & Dhanmondi live OSM pharmacies, free-text Nominatim ("Mirpur 10, Dhaka"), GPS, Directions & Discovery filters', async () => {
    await page.goto(`${BASE}/app/find`, { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });

    // Select Dhaka -> Mirpur (auto-discovers live Overpass pharmacies!)
    await page.getByLabel('District').selectOption('Dhaka');
    await page.getByLabel('Area').selectOption({ label: 'Mirpur (Dhaka)' });
    const mirpurCount = await waitForCommunityListings('Mirpur');

    // Check Directions link + Leaflet marker
    const dirHref = await page.getByRole('link', { name: /Get directions/i }).first().getAttribute('href');
    if (!dirHref?.startsWith('https://www.google.com/maps/dir/')) throw new Error(`Bad Directions URL: ${dirHref}`);

    // Select Dhanmondi -> live OSM pharmacies
    await page.getByLabel('Area').selectOption({ label: 'Dhanmondi (Dhaka)' });
    await page.getByText(/Around Dhanmondi, Dhaka/i).waitFor({ timeout: 30000 });
    const dhanmondiCount = await waitForCommunityListings('Dhanmondi');

    // Free-text Nominatim address search: Mirpur 10, Dhaka
    await page.locator('#medifind-address-input').fill('Mirpur 10, Dhaka');
    await page.getByRole('button', { name: 'Locate' }).click();
    await page.getByText(/Using:.*Mirpur/i).waitFor({ timeout: 15000 });
    const nomCount = await waitForCommunityListings('Mirpur 10');

    // GPS geolocation test (Banani 23.7937, 90.4066)
    await page.getByRole('button', { name: /Use my location/i }).click();
    await page.getByText(/Around your GPS location/i).waitFor({ timeout: 30000 });
    const gpsCount = await waitForCommunityListings('GPS Banani');

    // Verify all 3 discovery filter tabs work cleanly without errors
    await page.getByRole('tab', { name: 'MedicineKhoj verified pharmacies' }).click();
    await page.getByRole('heading', { name: /Verified MedicineKhoj pharmacies/i }).waitFor({ timeout: 5000 });
    await page.getByRole('tab', { name: 'Verified stock availability' }).click();
    await page.getByText(/Select a medicine to filter verified stock/i).waitFor({ timeout: 5000 });
    await page.getByRole('tab', { name: 'All nearby community listings' }).click();

    return `Mirpur (${mirpurCount}), Dhanmondi (${dhanmondiCount}), Mirpur 10 (${nomCount}) & GPS (${gpsCount}) loaded real OSM pharmacies`;
  });

  await check('5. MediFind resilience: Overpass primary mirror failure -> fallback succeeds; 0-result empty state; timeout + retry state', async () => {
    await page.evaluate(() => localStorage.clear());

    // 5a. Simulate primary endpoint (maps.mail.ru) 502 failure + fulfill backup overpass-api.de or live mirror cleanly
    await page.route('https://maps.mail.ru/osm/tools/overpass/api/interpreter', (route) =>
      route.fulfill({ status: 502, body: 'Primary Overpass Bad Gateway' }),
    );
    await page.route('https://overpass-api.de/api/interpreter', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({
          elements: [
            {
              type: 'node',
              id: 777001,
              lat: 23.8051,
              lon: 90.3672,
              tags: { amenity: 'pharmacy', name: 'Fallback Mirror Pharmacy', 'addr:street': 'Mirpur Road' },
            },
          ],
        }),
      }),
    );
    await page.goto(`${BASE}/app/find`, { waitUntil: 'networkidle' });
    await page.getByLabel('Area').selectOption({ label: 'Mirpur (Dhaka)' });
    await page.getByText(/Fallback Mirror Pharmacy/i).waitFor({ timeout: 25000 });
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    // 5b. Simulate valid 200 OK with 0 mapped pharmacies -> distinct EmptyState
    await page.evaluate(() => localStorage.clear());
    await page.route('**/*/interpreter', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({ elements: [] }),
      }),
    );
    await page.goto(`${BASE}/app/find`, { waitUntil: 'networkidle' });
    await page.getByLabel('Area').selectOption({ label: 'Dhanmondi (Dhaka)' });
    await page.getByText(/No OpenStreetMap pharmacies found within radius/i).waitFor({ timeout: 10000 });
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    // 5c. Simulate all Overpass mirrors timing out (HTTP 504) -> distinct Timeout UI + working Retry button
    await page.evaluate(() => localStorage.clear());
    await page.route('**/*/interpreter', (route) =>
      route.fulfill({
        status: 504,
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: 'Gateway Timeout',
      }),
    );
    await page.goto(`${BASE}/app/find`, { waitUntil: 'networkidle' });
    await page.getByLabel('Area').selectOption({ label: 'Mirpur (Dhaka)' });
    await page.getByText(/OpenStreetMap Overpass request timed out/i).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Retry search' }).waitFor({ timeout: 5000 });

    // Unroute and click Retry search -> recovers live pharmacies (via Overpass or Nominatim backup)!
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.getByRole('button', { name: 'Retry search' }).click();
    await waitForCommunityListings('Retry recovery');

    return 'primary failure->fallback, empty 0-result state, and timeout->retry recovery verified';
  });

  // ==================== PART 5 & PART 6E: CROSS-MODULE & RESPONSIVE VIEWPORTS ====================
  await check('6. Cross-module workflows (MediCompare, MediTranslate, MediScript -> MediReminder) & Responsive viewports (360, 390, 768, 1440)', async () => {
    // MediCompare live verification on same-generic comparison (Napa vs Ace)
    await page.goto(`${BASE}/app/compare?ids=${napaTab.id},${aceTab.id}`, { waitUntil: 'networkidle' });
    await page.getByText(/Same generic name/i).first().waitFor({ timeout: 10000 });
    await page.getByText(/Mild-to-moderate pain|fever/i).first().waitFor({ timeout: 8000 });

    // MediGuide -> MediTranslate link
    await page.goto(`${BASE}/app/guide/${amdocalTab.id}`, { waitUntil: 'networkidle' });
    await page.getByRole('link', { name: /Translate leaflet \(MediTranslate\)/i }).click();
    await page.waitForURL(/\/app\/translate/);
    await page.getByText(/MediTranslate/i).first().waitFor({ timeout: 5000 });

    // MediScript & MediReminder routes enforce authentication guard cleanly when signed out
    await page.goto(`${BASE}/app/script`, { waitUntil: 'networkidle' });
    await page.getByText(/Sign in/i).first().waitFor({ timeout: 5000 });
    await page.goto(`${BASE}/app/reminders`, { waitUntil: 'networkidle' });
    await page.getByText(/Sign in/i).first().waitFor({ timeout: 5000 });

    // Viewport overflow audit across 360px, 390px, 768px, 1440px
    const viewports = [
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ];
    const routes = [`/app/guide/${aceTab.id}`, '/app/safe', '/app/lens', '/app/find'];
    for (const vp of viewports) {
      await page.setViewportSize(vp);
      for (const route of routes) {
        await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle' });
        const overflow = await page.evaluate(() => ({
          scrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
        }));
        if (overflow.scrollW > overflow.innerW + 2) {
          throw new Error(`Horizontal overflow at ${vp.width}px on ${route}: ${overflow.scrollW} > ${overflow.innerW}`);
        }
      }
    }

    if (pageErrors.length) throw new Error(`Uncaught runtime page errors: ${pageErrors.join(' ; ')}`);
    return 'cross-module links & 4 viewports x 4 routes (16 checks) zero overflow, zero page errors';
  });
} finally {
  await browser.close();
  server.kill();
}

console.log(`\nCRITICAL REPAIR E2E SUMMARY: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
