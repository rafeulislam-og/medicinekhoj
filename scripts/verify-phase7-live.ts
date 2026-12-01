/**
 * Read-only live Supabase verifier for Phase 7 MediExpiry (`0006_mediexpiry_inventory.sql`).
 * Usage: npm run supabase:verify-expiry
 * Verifies live `medicine_inventory` columns, private `medicine_photos` Storage bucket,
 * anonymous RLS isolation, calendar-date query handling, and optional live two-user check.
 * Never prints credentials and never inserts fake personal inventory records.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { resolveSupabaseEnv } from '../src/lib/supabase';

for (const envFile of ['.env.local', '.env']) {
  const p = resolve(process.cwd(), envFile);
  if (existsSync(p) && typeof process.loadEnvFile === 'function') process.loadEnvFile(p);
}

const env = resolveSupabaseEnv(process.env as Record<string, string | undefined>);
if (!env.configured || !env.url || !env.publishableKey) {
  console.error('Blocked: Supabase env vars missing in .env.local.');
  process.exit(1);
}

const sb = createClient(env.url, env.publishableKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
console.log(`Target host: ${new URL(env.url).host}`);

let failed = 0;
async function check(name: string, fn: () => Promise<string | void>) {
  try {
    const detail = await fn();
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (e) {
    failed++;
    console.error(`FAIL  ${name} — ${(e as Error).message}`);
  }
}

const EXPECTED_COLUMNS = [
  'id',
  'user_id',
  'user_medicine_id',
  'brand_name',
  'generic_name',
  'strength',
  'dosage_form',
  'batch_no',
  'expiry_date',
  'quantity',
  'unit',
  'storage_location',
  'purchase_date',
  'notes',
  'image_path',
  'archived',
  'archived_at',
  'created_at',
  'updated_at',
] as const;

async function main() {
  await check('1. All 19 medicine_inventory columns exist in live PostgREST schema', async () => {
    const { data, error } = await sb.from('medicine_inventory').select(EXPECTED_COLUMNS.join(',')).limit(1);
    if (error) throw new Error(`${error.code ?? 'ERR'}: ${error.message}`);
    if ((data ?? []).length > 0) throw new Error(`Expected 0 rows visible to anon, got ${data!.length}`);
    return `${EXPECTED_COLUMNS.length}/19 columns present; 0 rows exposed to anon`;
  });

  await check('2. medicine_photos bucket exists and is private', async () => {
    const probePath = '00000000-0000-0000-0000-000000000000/probe.png';
    const up = await sb.storage
      .from('medicine_photos')
      .upload(probePath, new Uint8Array([0x89, 0x50, 0x4e, 0x47]), { contentType: 'image/png' });
    if (!up.error) throw new Error('Anonymous upload to medicine_photos unexpectedly succeeded!');
    if (/bucket not found/i.test(up.error.message)) {
      throw new Error(`medicine_photos bucket missing (${up.error.message})`);
    }

    const listRes = await sb.storage.from('medicine_photos').list('');
    if (!listRes.error && (listRes.data?.length ?? 0) > 0) {
      throw new Error(`Anon list exposed ${listRes.data!.length} items`);
    }

    const signed = await sb.storage.from('medicine_photos').createSignedUrl(probePath, 60);
    if (!signed.error) throw new Error('Anonymous createSignedUrl unexpectedly succeeded on medicine_photos!');

    const pub = await fetch(`${env.url}/storage/v1/object/public/medicine_photos/${probePath}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (pub.ok) throw new Error(`Public URL returned HTTP ${pub.status} on private medicine_photos bucket`);

    return `bucket present & private (upload denied: "${up.error.message}", signedUrl denied, public URL HTTP ${pub.status})`;
  });

  await check('3. Anonymous access denied on medicine_inventory & user_medicines', async () => {
    const invSel = await sb.from('medicine_inventory').select('*').limit(5);
    const umSel = await sb.from('user_medicines').select('*').limit(5);
    if (invSel.error || umSel.error) throw new Error(invSel.error?.message || umSel.error?.message);
    if ((invSel.data?.length ?? 0) > 0 || (umSel.data?.length ?? 0) > 0) {
      throw new Error('Personal cabinet data leaked to anon!');
    }

    const invIns = await sb.from('medicine_inventory').insert({
      user_id: '00000000-0000-0000-0000-000000000001',
      user_medicine_id: '00000000-0000-0000-0000-000000000002',
      brand_name: 'Probe',
      expiry_date: '2027-01-01',
      storage_location: 'Cabinet',
      archived: false,
      quantity: 1,
    });
    const umIns = await sb.from('user_medicines').insert({
      user_id: '00000000-0000-0000-0000-000000000001',
      custom_name: 'Probe',
    });
    if (!invIns.error || !umIns.error) {
      throw new Error('Anonymous INSERT unexpectedly succeeded!');
    }
    return `0 anon rows; INSERTs rejected ("${invIns.error.message}")`;
  });

  await check('4. Calendar-date queries on expiry_date & purchase_date work and reject invalid calendar dates', async () => {
    const qExpired = await sb
      .from('medicine_inventory')
      .select('id,expiry_date,purchase_date,archived')
      .lt('expiry_date', '2026-12-01')
      .eq('archived', false)
      .order('expiry_date', { ascending: true });
    if (qExpired.error) throw new Error(`lt expiry_date query failed: ${qExpired.error.message}`);

    const qRange = await sb
      .from('medicine_inventory')
      .select('id,expiry_date')
      .gte('expiry_date', '2026-12-01')
      .lte('expiry_date', '2026-12-31')
      .eq('archived', false);
    if (qRange.error) throw new Error(`range expiry_date query failed: ${qRange.error.message}`);

    const badDate = await sb
      .from('medicine_inventory')
      .select('id')
      .eq('expiry_date', '2026-02-30')
      .limit(1);
    if (!badDate.error) {
      throw new Error('Invalid calendar date 2026-02-30 was not rejected by PostgreSQL date type');
    }
    return `valid YYYY-MM-DD lt/gte/lte queries succeeded; invalid 2026-02-30 rejected ("${badDate.error.message}")`;
  });

  const emailA = process.env.TEST_USER_A_EMAIL;
  const passA = process.env.TEST_USER_A_PASSWORD;
  const emailB = process.env.TEST_USER_B_EMAIL;
  const passB = process.env.TEST_USER_B_PASSWORD;
  if (!emailA || !passA || !emailB || !passB) {
    console.log(
      'SKIP  5. Live authenticated User A vs User B cabinet & photo check — no confirmed TEST_USER_A_* / TEST_USER_B_* creds in env (covered by real-migration RLS suite in tests/integration/rls.test.ts)',
    );
  } else {
    await check('5. Live authenticated User A vs User B isolation on medicine_inventory & medicine_photos', async () => {
      const cA = createClient(env.url!, env.publishableKey!, { auth: { persistSession: false } });
      const cB = createClient(env.url!, env.publishableKey!, { auth: { persistSession: false } });
      const [sA, sB] = await Promise.all([
        cA.auth.signInWithPassword({ email: emailA, password: passA }),
        cB.auth.signInWithPassword({ email: emailB, password: passB }),
      ]);
      if (sA.error || sB.error || !sA.data.user || !sB.data.user) {
        throw new Error(sA.error?.message || sB.error?.message || 'Test sign-in failed');
      }
      const uidA = sA.data.user.id;
      const uidB = sB.data.user.id;
      const crossPhoto = await cB.storage
        .from('medicine_photos')
        .upload(`${uidA}/cross-probe.png`, new Uint8Array([0x89, 0x50, 0x4e, 0x47]), { contentType: 'image/png' });
      if (!crossPhoto.error) throw new Error('User B uploaded into User A folder!');
      const crossList = await cB.storage.from('medicine_photos').list(uidA);
      if (!crossList.error && (crossList.data?.length ?? 0) > 0) throw new Error('User B listed User A folder!');
      const { data: rowsB } = await cB.from('medicine_inventory').select('user_id');
      if ((rowsB ?? []).some((r) => r.user_id === uidA)) throw new Error('User B saw User A inventory!');
      return `User ${uidB.slice(0, 8)} isolated from User ${uidA.slice(0, 8)} (inventory & medicine_photos)`;
    });
  }

  console.log(`\nSummary: ${failed ? `${failed} FAILED` : 'ALL LIVE CHECKS PASSED'}`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
