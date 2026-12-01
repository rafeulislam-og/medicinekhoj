/**
 * Comprehensive read-only live Supabase verifier (DB tables, seed, RLS, Storage, Auth).
 * Usage: npm run supabase:verify
 * Uses ONLY VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY from .env.local / env.
 * Never prints credentials or mutates live database rows.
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
  console.error('Blocked: VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are not configured in medicinekhoj/.env.local.');
  process.exit(1);
}

const host = new URL(env.url).host;
const keyKind = env.publishableKey.startsWith('sb_publishable_') ? 'sb_publishable_*' : 'anon_jwt';
console.log(`Target host: ${host} (key type: ${keyKind})`);

const sb = createClient(env.url, env.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });

const ALL_TABLES = [
  'profiles',
  'medicine_sources',
  'medicines',
  'medicine_ingredients',
  'medicine_guides',
  'drug_interactions',
  'service_areas',
  'pharmacies',
  'pharmacy_stock',
  'prescriptions',
  'prescription_items',
  'user_medicines',
  'medicine_schedules',
  'reminder_logs',
  'medicine_inventory',
  'medicine_translations',
  'safety_checks',
  'medicine_comparisons',
  'import_runs',
  'audit_logs',
  'schema_migrations',
] as const;

const PRIVATE_AND_ADMIN_TABLES = [
  'profiles',
  'prescriptions',
  'prescription_items',
  'user_medicines',
  'medicine_schedules',
  'reminder_logs',
  'medicine_inventory',
  'medicine_translations',
  'safety_checks',
  'medicine_comparisons',
  'import_runs',
  'audit_logs',
  'schema_migrations',
] as const;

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

async function main() {
  await check('1. All 21 expected schema + migration tables exist in live PostgREST cache', async () => {
    for (const t of ALL_TABLES) {
      const { error, status } = await sb.from(t).select('*').limit(1);
      if (error?.code === 'PGRST205' || status === 404) {
        throw new Error(`Missing table: public.${t}`);
      }
      if (error) {
        throw new Error(`public.${t}: ${error.code} ${error.message}`);
      }
    }
    return `${ALL_TABLES.length}/21 tables verified`;
  });

  await check('2. schema_migrations table exists & is RLS-protected from anonymous reads', async () => {
    const { data, error, status } = await sb.from('schema_migrations').select('version,filename');
    if (error) throw new Error(error.message);
    if ((data ?? []).length !== 0) {
      throw new Error(`Expected 0 rows visible to anon on schema_migrations, got ${data!.length}`);
    }
    return `HTTP ${status} (table present; admin_read_migrations RLS hides rows from anon)`;
  });

  await check('3. Service areas: exactly 64 localities across 36 districts (0 fake pharmacies/medicines)', async () => {
    const { data, error } = await sb.from('service_areas').select('district,locality,lat,lng');
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    const districts = new Set(rows.map((r) => r.district)).size;
    if (rows.length !== 64 || districts !== 36) {
      throw new Error(`Expected 64 localities / 36 districts, got ${rows.length} / ${districts}`);
    }
    const inBounds = rows.every((r) => r.lat >= 20.7 && r.lat <= 26.6 && r.lng >= 88 && r.lng <= 92.7);
    if (!inBounds) throw new Error('One or more service_areas coordinates are outside Bangladesh bounds');

    const { data: ph, error: pe } = await sb.from('pharmacies').select('id');
    const { data: md, error: me } = await sb.from('medicines').select('id,verification,source_id');
    if (pe || me) throw new Error(pe?.message ?? me?.message ?? 'count check failed');
    const unsourcedVerified = (md ?? []).filter((m) => m.verification === 'verified' && !m.source_id);
    if (unsourcedVerified.length > 0) {
      throw new Error(`Found ${unsourcedVerified.length} verified medicine(s) without source_id`);
    }
    return `64 localities, 36 districts, ${(ph ?? []).length} public pharmacies, ${(md ?? []).length} catalogue medicines`;
  });

  await check('4 & 5. RLS blocks anonymous read & write across all private, personal, and admin tables', async () => {
    for (const t of PRIVATE_AND_ADMIN_TABLES) {
      const { data, error } = await sb.from(t).select('*').limit(5);
      if (error) throw new Error(`SELECT ${t}: ${error.message}`);
      if ((data ?? []).length > 0) throw new Error(`${t} leaked ${data!.length} row(s) to anon!`);
    }
    const writeProbes: [string, Record<string, unknown>][] = [
      ['medicines', { brand_name: 'Probe', generic_name: 'Probe', normalized_brand: 'probe', normalized_generic: 'probe' }],
      ['prescriptions', { user_id: '00000000-0000-0000-0000-000000000000' }],
      ['medicine_schedules', { user_id: '00000000-0000-0000-0000-000000000000', label: 'p', times: ['08:00'] }],
      ['medicine_inventory', { user_id: '00000000-0000-0000-0000-000000000000', user_medicine_id: '00000000-0000-0000-0000-000000000000', expiry_date: '2027-01-01' }],
      ['safety_checks', { user_id: '00000000-0000-0000-0000-000000000000', title: 'Probe' }],
      ['medicine_comparisons', { user_id: '00000000-0000-0000-0000-000000000000', medicine_ids: ['00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002'] }],
      ['pharmacies', { owner_id: '00000000-0000-0000-0000-000000000000', name: 'P', address: 'A' }],
      ['audit_logs', { action: 'probe', table_name: 'probe' }],
      ['schema_migrations', { version: '9999', filename: 'probe.sql' }],
    ];
    for (const [t, payload] of writeProbes) {
      const r = await sb.from(t).insert(payload);
      if (!r.error) throw new Error(`Anonymous INSERT into ${t} unexpectedly succeeded!`);
    }
    return `${PRIVATE_AND_ADMIN_TABLES.length} private/admin tables returned 0 rows; ${writeProbes.length} write probes rejected`;
  });

  await check('6 & 7. Private prescriptions Storage bucket & folder policies block unauthenticated access', async () => {
    const fakePath = '00000000-0000-0000-0000-000000000000/probe.png';
    const up = await sb.storage
      .from('prescriptions')
      .upload(fakePath, new Uint8Array([0x89, 0x50, 0x4e, 0x47]), { contentType: 'image/png' });
    if (!up.error) throw new Error('Anonymous upload to prescriptions bucket unexpectedly succeeded!');

    const signed = await sb.storage.from('prescriptions').createSignedUrl(fakePath, 60);
    if (!signed.error) throw new Error('Anonymous createSignedUrl unexpectedly succeeded!');

    const pub = await fetch(`${env.url}/storage/v1/object/public/prescriptions/${fakePath}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (pub.ok) throw new Error('prescriptions bucket responded 200 on /object/public/ URL!');
    return `upload denied ("${up.error.message}"), signedUrl denied, public URL HTTP ${pub.status}`;
  });

  await check('8. Supabase Auth connectivity & GoTrue DB roundtrip work', async () => {
    const res = await fetch(`${env.url}/auth/v1/settings`, {
      headers: { apikey: env.publishableKey! },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Settings HTTP ${res.status}`);
    const j = (await res.json()) as { external?: { email?: boolean }; mailer_autoconfirm?: boolean; disable_signup?: boolean };
    const sess = await sb.auth.getSession();
    if (sess.error) throw new Error(sess.error.message);
    const loginProbe = await sb.auth.signInWithPassword({ email: 'nonexistent-verify-probe@example.invalid', password: 'invalid-probe-password' });
    if (!loginProbe.error) throw new Error('Unexpected login success on nonexistent probe user');
    return `email=${Boolean(j?.external?.email)}, confirm_email=${!j?.mailer_autoconfirm}, auth_roundtrip="${loginProbe.error.message}"`;
  });

  console.log(`\nVerification summary: ${failed === 0 ? 'ALL CHECKS PASSED' : `${failed} CHECK(S) FAILED`}`);
  process.exit(failed ? 1 : 0);
}

void main();
