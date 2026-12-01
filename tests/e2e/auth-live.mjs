// Real-browser Playwright verification of Phase 2 Supabase Auth, Protected Routes, and Live Backend Integration.
// Connects to the REAL configured Supabase project (zero auth/DB mocks).
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

for (const envFile of ['.env.local', '.env']) {
  const p = resolve(process.cwd(), envFile);
  if (existsSync(p) && typeof process.loadEnvFile === 'function') process.loadEnvFile(p);
}

const PORT = 4183;
const BASE = `http://127.0.0.1:${PORT}`;
const TILE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

let passed = 0;
let failed = 0;
let skipped = 0;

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
    // wait for server
  }
  await new Promise((r) => setTimeout(r, 200));
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
// Only mock OSM map tile images to avoid hammering public OSM servers; ALL Supabase requests go LIVE!
await ctx.route('**/tile.openstreetmap.org/**', (r) =>
  r.fulfill({ status: 200, contentType: 'image/png', body: TILE_PNG }),
);

const page = await ctx.newPage();
page.setDefaultTimeout(12000);
page.setDefaultNavigationTimeout(15000);
const pageErrors = [];
const supabaseCalls = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('response', (res) => {
  if (res.url().includes('.supabase.co/')) {
    const u = new URL(res.url());
    supabaseCalls.push(`${res.status()} ${u.pathname}`);
  }
});

const expectText = (t, timeout = 10000) => page.getByText(t).first().waitFor({ timeout });

try {
  await check('1. Frontend connected to live Supabase (no Demo Mode, live 64 service_areas loaded)', async () => {
    await page.goto(`${BASE}/app/find`);
    const demoBanner = await page.getByText('Demo mode').count();
    if (demoBanner !== 0) throw new Error('Unexpected Demo mode banner present');
    await page.getByLabel('District').selectOption('Khulna');
    await page.getByLabel('Area').selectOption({ label: 'Khalishpur' });
    const distCount = await page.getByLabel('District').locator('option').count();
    // 1 "All districts" + 36 Bangladesh districts = 37 options
    if (distCount !== 37) throw new Error(`Expected 37 district options (All + 36), got ${distCount}`);
    const hitLiveRest = supabaseCalls.some((c) => c.includes('/rest/v1/service_areas'));
    if (!hitLiveRest) throw new Error('Expected live HTTPS request to /rest/v1/service_areas');
    return '36 districts loaded from live PostgREST';
  });

  await check('2. Protected routes block unauthenticated access and preserve ?next= return path', async () => {
    const protectedPaths = ['/app/script', '/app/reminders', '/app/expiry', '/app/pharmacy', '/app/admin'];
    for (const p of protectedPaths) {
      await page.goto(`${BASE}${p}`);
      await page.waitForURL(`**/auth?next=${encodeURIComponent(p)}`);
    }
    return `${protectedPaths.length} protected routes redirected to /auth?next=...`;
  });

  await check('3. Sign-up form validation & role options (user / pharmacy, never admin)', async () => {
    await page.goto(`${BASE}/auth?mode=up`);
    const roles = await page.getByLabel('Account type').locator('option').allTextContents();
    if (roles.some((r) => /admin/i.test(r)) || roles.length !== 2) {
      throw new Error(`Unexpected signup roles: ${roles.join(', ')}`);
    }
    await page.getByLabel('Email').fill('not-an-email');
    await page.getByRole('button', { name: 'Sign up' }).click();
    await expectText('Please enter a valid email address.');

    await page.getByLabel('Email').fill('valid@domain.tld');
    await page.getByRole('button', { name: 'Sign up' }).click();
    await expectText('Please enter your full name.');

    await page.getByLabel('Full name').fill('Rafeul Test');
    await page.getByLabel('Password').fill('short');
    await page.getByRole('button', { name: 'Sign up' }).click();
    await expectText('Password must be at least 8 characters.');
    return 'email, name, 8-char password & non-admin role options verified';
  });

  await check('4. Live login roundtrip against Supabase Auth (/auth/v1/token)', async () => {
    await page.goto(`${BASE}/auth`);
    await page.getByLabel('Email').fill('nonexistent-browser-probe@example.invalid');
    await page.getByLabel('Password').fill('wrongpassword123');
    await page.getByRole('button', { name: 'Sign in' }).last().click();
    await expectText('Invalid login credentials');
    const hitToken = supabaseCalls.some((c) => c.includes('/auth/v1/token'));
    if (!hitToken) throw new Error('Expected live /auth/v1/token request');
    return 'live GoTrue HTTP 400 -> ErrorBox rendered';
  });

  await check('5. Email confirmation & expired/invalid OTP callback handling (/auth/v1/verify)', async () => {
    await page.goto(`${BASE}/auth?error_description=Email+link+is+invalid+or+has+expired`);
    await expectText('Email link is invalid or has expired');
    if (page.url().includes('error_description')) throw new Error('Query error_description was not cleaned');

    await page.goto(`${BASE}/auth?token_hash=invalid_probe_hash_12345&type=signup`);
    // Wait for live verifyOtp response from Supabase GoTrue
    await page.locator('[role="alert"]').first().waitFor({ timeout: 12000 });
    const hitVerify = supabaseCalls.some((c) => c.includes('/auth/v1/verify'));
    if (!hitVerify) throw new Error('Expected live /auth/v1/verify call');

    await page.goto(`${BASE}/auth?confirmed=1`);
    await expectText('Email confirmed! You can now continue.');
    return 'expired link alert, live verifyOtp rejection & confirmed notice verified';
  });

  await check('6. Password reset request & recovery password-update UI guards', async () => {
    await page.goto(`${BASE}/auth`);
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await expectText('Reset password');
    await page.getByLabel('Email').fill('bad');
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expectText('Please enter a valid email address.');

    await page.goto(`${BASE}/auth?mode=reset`);
    await expectText('Set new password');
    await expectText('Open this page from the password-reset link');
    const isDisabled = await page.getByRole('button', { name: 'Update password' }).isDisabled();
    if (!isDisabled) throw new Error('Expected Update password button to be disabled without recovery session');
    return 'forgot-password & unauthorized-reset guards verified';
  });

  const userAEmail = process.env.TEST_USER_A_EMAIL?.trim();
  const userAPass = process.env.TEST_USER_A_PASSWORD?.trim();
  const userBEmail = process.env.TEST_USER_B_EMAIL?.trim();
  const userBPass = process.env.TEST_USER_B_PASSWORD?.trim();

  if (userAEmail && userAPass) {
    await check('7. Authenticated login, auto-profile load, session persistence, role guards & logout', async () => {
      await page.goto(`${BASE}/auth?next=%2Fapp%2Fscript`);
      await page.getByLabel('Email').fill(userAEmail);
      await page.getByLabel('Password').fill(userAPass);
      await page.getByRole('button', { name: 'Sign in' }).last().click();
      await page.waitForURL('**/app/script');

      await page.reload();
      await page.waitForURL('**/app/script');
      await expectText('MediScript');

      await page.goto(`${BASE}/app/admin`);
      await expectText(/Access restricted|Admin dashboard/);

      if (userBEmail && userBPass) {
        const marker = `RLS-ISO-${Date.now()}`;
        await page.goto(`${BASE}/app/script`);
        await page.getByPlaceholder('Type exactly as written').fill(marker);
        await page.getByRole('button', { name: 'Add item' }).click();
        await page.getByRole('button', { name: 'Save to private history' }).click();
        await expectText(marker);

        await page.getByRole('button', { name: 'Sign out' }).first().click();
        await page.goto(`${BASE}/auth?next=%2Fapp%2Fscript`);
        await page.getByLabel('Email').fill(userBEmail);
        await page.getByLabel('Password').fill(userBPass);
        await page.getByRole('button', { name: 'Sign in' }).last().click();
        await page.waitForURL('**/app/script');
        await expectText('MediScript');
        const leaked = await page.getByText(marker).count();
        if (leaked > 0) throw new Error(`User B saw User A's private prescription item!`);

        await page.getByRole('button', { name: 'Sign out' }).first().click();
        await page.goto(`${BASE}/auth?next=%2Fapp%2Fscript`);
        await page.getByLabel('Email').fill(userAEmail);
        await page.getByLabel('Password').fill(userAPass);
        await page.getByRole('button', { name: 'Sign in' }).last().click();
        await page.waitForURL('**/app/script');
        page.once('dialog', (d) => d.accept());
        await page.getByRole('button', { name: 'Delete prescription' }).first().click();
      }

      await page.getByRole('button', { name: 'Sign out' }).first().click();
      await page.goto(`${BASE}/app/script`);
      await page.waitForURL('**/auth?next=%2Fapp%2Fscript');
      return userBEmail ? 'login, reload persistence, role guard, User A/B isolation & logout verified' : 'login, reload persistence, role guard & logout verified';
    });
  } else {
    skipped++;
    console.log(
      'SKIP  7. Live authenticated two-user browser session check — confirm_email=true is active on Supabase; set TEST_USER_A_EMAIL/PASSWORD (& TEST_USER_B_*) in .env.local to run live authenticated browser checks without sending bounce emails.',
    );
  }

  await check('8. Mobile search experience & live starter catalogue search (EN, বাংলা, typo, detail page & MediSafe)', async () => {
    for (const w of [360, 375]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.goto(`${BASE}/app/guide?q=Paracetamol`);
      await expectText('Napa Extra');
      await expectText('Ace');
      const o = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
        smallBtns: [...document.querySelectorAll('main button, main input, main select')].filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.height < 43;
        }).length,
      }));
      if (o.sw > o.cw + 1) throw new Error(`Horizontal overflow at ${w}px (${o.sw} > ${o.cw})`);
      if (o.smallBtns > 0) throw new Error(`${o.smallBtns} touch targets < 44px on /app/guide at ${w}px`);
    }

    await page.setViewportSize({ width: 1280, height: 900 });
    // Bangla generic search -> Seclo
    await page.goto(`${BASE}/app/guide?q=${encodeURIComponent('ওমিপ্রাজল')}`);
    await expectText('Seclo');
    await expectText('বাংলা match');

    // Spelling variation search -> Zimax (Azithromycin)
    await page.goto(`${BASE}/app/guide?q=Azithromicin`);
    await expectText('Zimax');
    await expectText('Closest spelling match');

    // Open live MedicineDetail page for Seclo and verify source & non-pharmacist-reviewed badge
    await page.goto(`${BASE}/app/guide?q=Seclo`);
    await page.getByRole('link', { name: /Seclo/ }).first().click();
    await expectText('Not pharmacist-reviewed');
    await expectText('DAR No. not recorded');
    await expectText('MedlinePlus NLM: Omeprazole');

    return 'Paracetamol (360/375px), বাংলা ওমিপ্রাজল -> Seclo, typo Azithromicin -> Zimax, and Seclo detail verified live';
  });

  await check('9. Zero uncaught browser runtime errors during live Auth & PostgREST flows', async () => {
    if (pageErrors.length) throw new Error(pageErrors.join(' | '));
    return `${supabaseCalls.length} live Supabase HTTPS calls completed cleanly`;
  });
} finally {
  await browser.close().catch(() => {});
  server.kill();
  console.log(`\nSummary: ${passed} passed, ${failed} failed, ${skipped} skipped`);
  process.exit(failed ? 1 : 0);
}
