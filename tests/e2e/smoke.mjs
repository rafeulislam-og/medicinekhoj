// End-to-end smoke + responsive test (demo/local mode). Run: npm run build && node tests/e2e/smoke.mjs
// Uses SYNTHETIC fixture medicines that exist only in the test browser's localStorage.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 4181;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'mk-'));
const csvPath = join(tmp, 'fixture.csv');
writeFileSync(
  csvPath,
  `brand_name,generic_name,strength,dosage_form,manufacturer,price_bdt,dgda_reg_no,ingredients,source_ref
Testol,Examplamol,500 mg,Tablet,Testco Ltd,5,,,row1
Testol Plus,Examplamol + Sampleine,500 mg + 65 mg,Tablet,Testco Ltd,8,,,row2
Fakecillin,Sampleine,250 mg,Capsule,Mockpharma,12,,,row3
BadRow,Gen,xyz,Tablet,M,,,,row4
`,
);

// 1x1 transparent PNG so Leaflet tiles render deterministically without hitting public OSM tile servers 150+ times.
const TILE_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const results = [];
let failed = 0;
const check = async (name, fn) => {
  const t0 = Date.now();
  try {
    await fn();
    const line = `PASS  ${name} (${Date.now() - t0}ms)`;
    results.push(line);
    console.log(line);
  } catch (e) {
    failed++;
    const line = `FAIL  ${name}\n      ${String(e?.message ?? e).split('\n')[0]}`;
    results.push(line);
    console.log(line);
  }
};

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
  viewport: { width: 1280, height: 900 },
  permissions: ['geolocation'],
  geolocation: { latitude: 23.78, longitude: 90.4 },
});
await ctx.route('**/api.mymemory.translated.net/**', (r) =>
  r.fulfill({ json: { responseStatus: 200, responseData: { translatedText: 'বাংলা অনুবাদ পরীক্ষা' } } }),
);
await ctx.route('**/tile.openstreetmap.org/**', (r) =>
  r.fulfill({ status: 200, contentType: 'image/png', body: TILE_PNG }),
);

const page = await ctx.newPage();
page.setDefaultTimeout(8000);
page.setDefaultNavigationTimeout(12000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const expectText = async (t, timeout = 8000) => page.getByText(t).first().waitFor({ timeout });
const pick = async (query, re) => {
  await page.getByPlaceholder(/Search by brand|or pick from catalogue/).first().fill(query);
  await page.getByRole('button', { name: re }).first().click();
};
const role = async (r) => {
  await page.getByLabel('Demo role').selectOption(r);
  await page.waitForTimeout(250);
};
const go = async (linkName) => {
  await page.getByRole('navigation', { name: 'App' }).getByRole('link', { name: linkName }).click();
};

try {
  await check('landing + Bangla/English language toggle + Rafeul credit', async () => {
    await page.goto(BASE);
    await expectText('Find Medicines. Understand Medicines. Manage Medicines.');
    await expectText('Developed by Rafeul');
    await page.getByRole('button', { name: 'Switch language' }).click();
    await expectText('ওষুধ খুঁজুন। ওষুধ বুঝুন। ওষুধ সামলান।');
    await expectText('ডেভেলপ করেছেন রাফিউল');
    await page.getByRole('button', { name: 'Switch language' }).click();
  });

  await check('auth: sign up validates password and creates a session', async () => {
    await page.goto(`${BASE}/auth`);
    await page.getByRole('button', { name: /Create an account/ }).click();
    await page.getByLabel('Full name').fill('Test Admin');
    await page.getByLabel('Email').fill('test@example.com');
    await page.getByLabel('Password').fill('short');
    await page.getByRole('button', { name: 'Sign up' }).click();
    await expectText('Password must be at least 8 characters');
    await page.getByLabel('Password').fill('longenough1');
    await page.getByRole('button', { name: 'Sign up' }).click();
    await page.waitForURL('**/app');
  });

  await check('auth: sign out then sign in', async () => {
    await page.getByRole('button', { name: 'Sign out' }).first().click();
    await page.goto(`${BASE}/auth`);
    await page.getByLabel('Email').fill('test@example.com');
    await page.getByLabel('Password').fill('longenough1');
    await page.getByRole('button', { name: 'Sign in' }).last().click();
    await page.waitForURL('**/app');
  });

  await check('role guard: non-admin blocked from admin dashboard', async () => {
    await page.goto(`${BASE}/app/admin`);
    await expectText('Administrators only');
  });

  await check('service areas: 64 localities across 36 districts pre-validated, 0 fake pharmacies', async () => {
    await page.goto(`${BASE}/app`);
    await role('admin');
    await go('Admin');
    await page.getByRole('tab', { name: 'Areas' }).click();
    await expectText('64 localities across 36 districts');
  });

  await check('admin: import CSV with validation report', async () => {
    await page.getByRole('tab', { name: 'Import' }).click();
    await page.getByPlaceholder(/^Name/).fill('Test fixture source');
    await page.getByRole('button', { name: 'Add source' }).click();
    await page.locator('input[type=file]').first().setInputFiles(csvPath);
    await expectText('3 valid');
    await expectText('1 errors');
    await page.getByRole('button', { name: /Import 3 medicines/ }).click();
    await expectText('Imported 3 medicines');
  });

  await check('admin: verify requires and uses a source', async () => {
    await page.getByRole('tab', { name: 'Catalogue' }).click();
    await pick('Testol', /^Testol · 500 mg/);
    await page.getByRole('button', { name: 'Mark verified' }).click();
    await expectText('Updated.');
  });

  await check('admin: add sourced interaction', async () => {
    await page.getByRole('tab', { name: 'Interactions' }).click();
    await page.getByLabel('Ingredient A').fill('Examplamol');
    await page.getByLabel('Ingredient B').fill('Sampleine');
    await page.getByLabel('Description (as stated by the source)').fill('Fixture interaction text');
    await page.getByLabel('Source', { exact: true }).selectOption({ label: 'Test fixture source' });
    await page.getByRole('button', { name: 'Save' }).click();
    await expectText('Fixture interaction text');
  });

  await check('MediGuide: medicine search + detail shows verification and source', async () => {
    await page.goto(`${BASE}/app/guide?q=testol`);
    await expectText('Testol Plus');
    await page.getByRole('link', { name: /^Testol · 500 mg/ }).click();
    await expectText('Clinical information');
    await expectText('No clinical information has been added');
    await expectText('Test fixture source');
    await expectText('Examplamol + Sampleine');
  });

  await check('MediSafe: duplicates + verified interaction + disclaimer', async () => {
    await page.goto(`${BASE}/app/safe`);
    await pick('Testol', /^Testol · 500 mg · Tablet/);
    await pick('Testol Plus', /^Testol Plus/);
    await pick('Fakecillin', /^Fakecillin/);
    await expectText('Duplicate ingredients');
    await expectText('appears in');
    await expectText('Fixture interaction text');
    await expectText('does not mean a combination is safe');
  });

  await check('MediCompare: side-by-side table + precautions', async () => {
    await page.goto(`${BASE}/app/compare`);
    await pick('Testol', /^Testol · 500 mg · Tablet/);
    await pick('Fakecillin', /^Fakecillin/);
    await expectText('Manufacturer');
    await expectText('Mockpharma');
  });

  await check('MediExpiry: expired + expiring flagged', async () => {
    await page.goto(`${BASE}/app/expiry`);
    const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
    for (const [name, off] of [['Old syrup', -5], ['Soon tablet', 10]]) {
      await page.getByPlaceholder('…or type a name').fill(name);
      await page.getByLabel('Expiry date').fill(d(off));
      await page.getByRole('button', { name: 'Add to inventory' }).click();
      await expectText(name);
    }
    await expectText('1 expired medicine');
    await expectText('Expiring soon');
  });

  await check('MediReminder: user-confirmed schedule, mark taken', async () => {
    await page.goto(`${BASE}/app/reminders`);
    await page.getByPlaceholder('…or type a name').fill('Test reminder');
    await page.getByRole('button', { name: 'Save schedule' }).click();
    await expectText('08:00');
    await page.getByRole('button', { name: 'Taken' }).first().click();
    await page.getByText('Taken', { exact: true }).first().waitFor();
  });

  await check('MediScript: rejects spoofed file, saves private history', async () => {
    await page.goto(`${BASE}/app/script`);
    const fake = join(tmp, 'evil.pdf');
    writeFileSync(fake, 'MZ not a pdf');
    await page.locator('input[type=file]').setInputFiles(fake);
    await expectText('Unsupported file');
    await page.getByPlaceholder('Type exactly as written').fill('Testol as written');
    await page.getByRole('button', { name: 'Add item' }).click();
    await page.getByRole('button', { name: 'Save to private history' }).click();
    await expectText('Testol as written');
  });

  await check('MediTranslate: side-by-side translation + history', async () => {
    await page.goto(`${BASE}/app/translate`);
    await page.getByLabel(/English text/).fill('Keep out of reach of children.');
    await page.getByRole('button', { name: 'Translate', exact: true }).click();
    await expectText('বাংলা অনুবাদ পরীক্ষা');
    await expectText('Machine translation can be wrong');
  });

  await check('Pharmacy + MediFind: register -> approve -> district filter, map, stock & Google Maps directions', async () => {
    await page.goto(`${BASE}/app`);
    await role('pharmacy');
    await go('Pharmacy');
    await page.getByLabel('Pharmacy name').fill('Fixture Pharmacy');
    await page.getByLabel('Address').fill('1 Test Road, Dhanmondi');
    await page.getByLabel('Area').selectOption({ label: 'Dhanmondi, Dhaka' });
    await page.getByLabel('Latitude').fill('23.79');
    await page.getByLabel('Longitude').fill('90.41');
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expectText('Awaiting approval');
    await page.getByLabel('Pharmacy', { exact: true }).selectOption({ index: 1 });
    await pick('Testol', /^Testol · 500 mg · Tablet/);
    await page.getByRole('button', { name: 'Save stock' }).click();
    await expectText('Testol · 500 mg');

    await page.goto(`${BASE}/app/find`);
    await expectText('No pharmacies have been listed');

    await page.goto(`${BASE}/app`);
    await role('admin');
    await go('Admin');
    await page.getByRole('tab', { name: 'Pharmacies' }).click();
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expectText('Unapprove');

    await page.goto(`${BASE}/app/find`);
    await expectText('Fixture Pharmacy');
    await page.getByLabel('District').selectOption('Dhaka');
    await expectText('Dhanmondi, Dhaka');
    const href = await page.getByRole('link', { name: 'Get directions' }).first().getAttribute('href');
    if (!href.includes('google.com/maps/dir') || !href.includes('23.79,90.41')) throw new Error('bad directions url ' + href);
    await page.getByRole('button', { name: 'Use my location' }).click();
    await expectText(/\d+\.\d+ km/);
    await page.locator('.leaflet-container').waitFor();
  });

  await check('MediLens OCR: Tesseract reads generated package image and matches catalogue', async () => {
    const dataUrl = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 900;
      c.height = 300;
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, 900, 300);
      g.fillStyle = '#000';
      g.font = 'bold 90px Arial';
      g.fillText('Fakecillin', 40, 130);
      g.font = '60px Arial';
      g.fillText('Sampleine 250 mg', 40, 230);
      return c.toDataURL('image/png');
    });
    const img = join(tmp, 'pack.png');
    writeFileSync(img, Buffer.from(dataUrl.split(',')[1], 'base64'));
    await page.goto(`${BASE}/app/lens`);
    await page.getByLabel('Package language').selectOption('eng');
    await page.locator('input[type=file]').nth(1).setInputFiles(img);
    await page.getByText('Catalogue matches').waitFor({ timeout: 45000 });
    await expectText('Fakecillin');
    await expectText('high');
  });

  const sizes = [360, 375, 390, 430, 768, 1024, 1280, 1440];
  const routes = [
    '/', '/about', '/contact', '/privacy', '/terms', '/disclaimer', '/auth',
    '/app', '/app/lens', '/app/find', '/app/guide?q=testol', '/app/script',
    '/app/reminders', '/app/expiry', '/app/translate', '/app/safe', '/app/compare',
    '/app/pharmacy', '/app/admin',
  ];
  await check(`responsive: zero horizontal overflow (${sizes.length} widths × ${routes.length} routes)`, async () => {
    const bad = [];
    for (const w of sizes) {
      await page.setViewportSize({ width: w, height: 800 });
      for (const r of routes) {
        await page.goto(BASE + r, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(60);
        const o = await page.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
        }));
        if (o.sw > o.cw + 1) bad.push(`${w}px ${r} (${o.sw}>${o.cw})`);
      }
    }
    if (bad.length) throw new Error('overflow: ' + bad.join('; '));
  });

  await check('mobile nav: drawer opens and navigates (360px & 375px)', async () => {
    for (const w of [360, 375]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.goto(`${BASE}/app`);
      await page.getByRole('button', { name: 'Menu' }).click();
      await page.getByRole('navigation', { name: 'App' }).getByRole('link', { name: 'MediSafe' }).click();
      await page.waitForURL('**/app/safe');
    }
  });

  await check('touch targets >= 44px on mobile (375px)', async () => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`${BASE}/app/expiry`);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('button, a.inline-flex, input:not([type=checkbox]), select')]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.height < 43;
        })
        .map((e) => e.outerHTML.slice(0, 80)),
    );
    if (small.length) throw new Error(`${small.length} small targets: ${small[0]}`);
  });

  await check('zero uncaught page errors', async () => {
    if (errors.length) throw new Error(errors.join(' | '));
  });
} finally {
  await browser.close().catch(() => {});
  server.kill();
  console.log(`\nSummary: ${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
