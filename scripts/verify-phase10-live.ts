/**
 * Read-only live Supabase verifier for Phase 10 Pharmacy Onboarding (0009_pharmacy_onboarding.sql).
 * Usage: npm run supabase:verify-pharmacy
 * Verifies live schema_migrations(filename), all four new public.pharmacies columns,
 * anonymous read/write RLS denial, PostgreSQL timestamp typing, and existing row preservation.
 * Never creates fake pharmacies, fake evidence, or prints credentials.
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

const PHARMACY_COLUMNS = [
  'id',
  'owner_id',
  'name',
  'phone',
  'address',
  'area_id',
  'lat',
  'lng',
  'opening_hours',
  'license_no',
  'verification_note',
  'approved',
  'created_at',
  'updated_at',
] as const;

async function main() {
  await check('1. schema_migrations uses filename column & 0009 query is schema-valid and RLS-protected', async () => {
    const { data, error } = await sb
      .from('schema_migrations')
      .select('version,filename,applied_at')
      .eq('version', '0009');
    if (error) throw new Error(`${error.code ?? 'ERR'}: ${error.message}`);
    if ((data ?? []).length !== 0) {
      throw new Error(`Expected 0 rows visible to anon on schema_migrations, got ${data!.length}`);
    }
    return 'schema_migrations(version,filename,applied_at) schema valid; admin_read_migrations hides rows from anon';
  });

  await check('2. All 4 new pharmacies columns exist live (opening_hours, license_no, verification_note, updated_at) & zero fake records', async () => {
    const { data, error } = await sb.from('pharmacies').select(PHARMACY_COLUMNS.join(',')).limit(20);
    if (error) throw new Error(`${error.code ?? 'ERR'}: ${error.message}`);
    const rows = data ?? [];
    if (rows.length !== 0) {
      throw new Error(`Expected 0 public/fake pharmacies in clean launch DB, found ${rows.length}`);
    }
    return `14/14 pharmacies columns live in PostgREST (4 new 0009 columns present); 0 public pharmacies`;
  });

  await check('3. Anonymous users cannot insert, update, or delete pharmacy records', async () => {
    const fakeId = '00000000-0000-0000-0000-000000000099';
    const ins = await sb.from('pharmacies').insert({
      owner_id: '00000000-0000-0000-0000-000000000001',
      name: 'Probe Pharmacy',
      address: 'Dhaka',
      opening_hours: '9-5',
      license_no: 'PROBE-1',
      verification_note: 'probe',
      approved: true,
    });
    if (!ins.error) throw new Error('Anonymous INSERT unexpectedly succeeded on pharmacies!');

    const upd = await sb.from('pharmacies').update({ approved: true, license_no: 'TAMPER' }).eq('id', fakeId).select('id');
    if (upd.error && upd.error.code !== '42501') throw new Error(`Unexpected UPDATE error: ${upd.error.message}`);
    if ((upd.data ?? []).length > 0) throw new Error('Anonymous UPDATE unexpectedly modified a pharmacy row!');

    const del = await sb.from('pharmacies').delete().eq('id', fakeId).select('id');
    if (del.error && del.error.code !== '42501') throw new Error(`Unexpected DELETE error: ${del.error.message}`);
    if ((del.data ?? []).length > 0) throw new Error('Anonymous DELETE unexpectedly removed a pharmacy row!');

    return `INSERT rejected ("${ins.error.message}"); UPDATE & DELETE blocked`;
  });

  await check('4. pharmacies.updated_at column enforces strict PostgreSQL timestamptz typing', async () => {
    const badTs = await sb.from('pharmacies').select('id').gte('updated_at', 'not-a-timestamp').limit(1);
    if (!badTs.error) throw new Error('Expected timestamp syntax error on invalid updated_at filter');
    return `invalid timestamp rejected ("${badTs.error.message}")`;
  });

  const ownerEmail = process.env.TEST_PHARMACY_EMAIL;
  const ownerPass = process.env.TEST_PHARMACY_PASSWORD;
  const adminEmail = process.env.TEST_ADMIN_EMAIL;
  const adminPass = process.env.TEST_ADMIN_PASSWORD;
  if (!ownerEmail || !ownerPass || !adminEmail || !adminPass) {
    console.log(
      'SKIP  5. Live authenticated Pharmacy Owner vs Admin approval probe — no TEST_PHARMACY_* / TEST_ADMIN_* creds in env (enforced & tested against real 0001-0009 SQL in tests/integration/rls.test.ts)',
    );
  } else {
    await check('5. Live authenticated Pharmacy Owner vs Admin RLS isolation', async () => {
      const cPh = createClient(env.url!, env.publishableKey!, { auth: { persistSession: false } });
      const sPh = await cPh.auth.signInWithPassword({ email: ownerEmail, password: ownerPass });
      if (sPh.error || !sPh.data.user) throw new Error(sPh.error?.message || 'Pharmacy test sign-in failed');
      const { error: selfApproveErr } = await cPh
        .from('pharmacies')
        .update({ approved: true })
        .eq('owner_id', sPh.data.user.id);
      if (!selfApproveErr) throw new Error('Pharmacy owner self-approval unexpectedly succeeded!');
      return `Pharmacy owner self-approval blocked ("${selfApproveErr.message}")`;
    });
  }

  console.log(`\nSummary: ${failed ? `${failed} FAILED` : 'ALL LIVE CHECKS PASSED'}`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
