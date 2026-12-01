/**
 * Read-only live Supabase verifier for Phase 8 MediTranslate (`0007_meditranslate_documents.sql`).
 * Usage: npm run supabase:verify-translate
 * Verifies live `medicine_translations` 0007 columns, private `leaflet_documents` Storage bucket,
 * anonymous RLS isolation, PostgreSQL schema/type validation, and optional two-user isolation.
 * Never prints credentials and never inserts fake translation records.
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
  'document_title',
  'document_path',
  'document_mime',
  'page_count',
  'extraction_method',
  'ocr_confidence',
  'sections_json',
  'source_text',
  'translated_text',
  'source_lang',
  'target_lang',
  'engine',
  'engine_version',
  'review_status',
  'created_at',
  'updated_at',
] as const;

async function main() {
  await check('1. All 18 medicine_translations columns (0001 + 0007) exist & schema_migrations is protected', async () => {
    const { data, error } = await sb.from('medicine_translations').select(EXPECTED_COLUMNS.join(',')).limit(1);
    if (error) throw new Error(`${error.code ?? 'ERR'}: ${error.message}`);
    if ((data ?? []).length > 0) throw new Error(`Expected 0 rows visible to anon, got ${data!.length}`);

    const migRes = await sb.from('schema_migrations').select('version').eq('version', '0007');
    if (migRes.error) throw new Error(`schema_migrations probe failed: ${migRes.error.message}`);
    if ((migRes.data ?? []).length !== 0) throw new Error('schema_migrations leaked rows to anon!');
    return `${EXPECTED_COLUMNS.length}/18 columns live in PostgREST; schema_migrations protected by admin_read_migrations RLS`;
  });

  await check('2. leaflet_documents bucket exists and is private', async () => {
    const probePath = '00000000-0000-0000-0000-000000000000/probe.pdf';
    const up = await sb.storage
      .from('leaflet_documents')
      .upload(probePath, new Uint8Array([0x25, 0x50, 0x44, 0x46]), { contentType: 'application/pdf' });
    if (!up.error) throw new Error('Anonymous upload to leaflet_documents unexpectedly succeeded!');
    if (/bucket not found/i.test(up.error.message)) {
      throw new Error(`leaflet_documents bucket missing (${up.error.message})`);
    }

    const listRes = await sb.storage.from('leaflet_documents').list('');
    if (!listRes.error && (listRes.data?.length ?? 0) > 0) {
      throw new Error(`Anon list exposed ${listRes.data!.length} items`);
    }

    const signed = await sb.storage.from('leaflet_documents').createSignedUrl(probePath, 60);
    if (!signed.error) throw new Error('Anonymous createSignedUrl unexpectedly succeeded on leaflet_documents!');

    const pub = await fetch(`${env.url}/storage/v1/object/public/leaflet_documents/${probePath}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (pub.ok) throw new Error(`Public URL returned HTTP ${pub.status} on private leaflet_documents bucket`);

    return `bucket present & private (upload denied: "${up.error.message}", signedUrl denied, public URL HTTP ${pub.status})`;
  });

  await check('3. Anonymous reads and writes rejected on medicine_translations', async () => {
    const sel = await sb.from('medicine_translations').select('*').limit(5);
    if (sel.error) throw new Error(sel.error.message);
    if ((sel.data ?? []).length > 0) throw new Error(`Exposed ${sel.data!.length} private translation row(s)!`);

    const ins = await sb.from('medicine_translations').insert({
      user_id: '00000000-0000-0000-0000-000000000001',
      document_title: 'Probe Leaflet',
      document_path: '00000000-0000-0000-0000-000000000001/probe.pdf',
      page_count: 2,
      engine: 'libretranslate',
      engine_version: 'libretranslate-v1',
      review_status: 'machine_draft',
      source_text: 'Sample',
      translated_text: 'নমুনা',
    });
    if (!ins.error) throw new Error('Anonymous INSERT unexpectedly succeeded on medicine_translations!');
    return `0 anon rows; INSERT rejected ("${ins.error.message}")`;
  });

  await check('4. Stored translation schema types & review_status query validation work live', async () => {
    const qValid = await sb
      .from('medicine_translations')
      .select('id,review_status,page_count,engine,engine_version')
      .eq('review_status', 'machine_draft')
      .gte('page_count', 1)
      .order('created_at', { ascending: false });
    if (qValid.error) throw new Error(`review_status/page_count query failed: ${qValid.error.message}`);

    const qBadInt = await sb
      .from('medicine_translations')
      .select('id')
      .eq('page_count', 'notanumber' as any)
      .limit(1);
    if (!qBadInt.error) throw new Error('Invalid integer page_count query was not rejected!');

    return `machine_draft & page_count>=1 query valid; invalid integer rejected ("${qBadInt.error.message}")`;
  });

  const emailA = process.env.TEST_USER_A_EMAIL;
  const passA = process.env.TEST_USER_A_PASSWORD;
  const emailB = process.env.TEST_USER_B_EMAIL;
  const passB = process.env.TEST_USER_B_PASSWORD;
  if (!emailA || !passA || !emailB || !passB) {
    console.log(
      'SKIP  5. Live authenticated User A vs User B translation & leaflet_documents check — no confirmed TEST_USER_A_* / TEST_USER_B_* creds in env (covered by real-migration RLS suite in tests/integration/rls.test.ts)',
    );
  } else {
    await check('5. Live authenticated User A vs User B isolation on medicine_translations & leaflet_documents', async () => {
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
      const crossDoc = await cB.storage
        .from('leaflet_documents')
        .upload(`${uidA}/cross-probe.pdf`, new Uint8Array([0x25, 0x50, 0x44, 0x46]), { contentType: 'application/pdf' });
      if (!crossDoc.error) throw new Error('User B uploaded into User A leaflet folder!');
      const crossList = await cB.storage.from('leaflet_documents').list(uidA);
      if (!crossList.error && (crossList.data?.length ?? 0) > 0) throw new Error('User B listed User A leaflet folder!');
      const { data: rowsB } = await cB.from('medicine_translations').select('user_id');
      if ((rowsB ?? []).some((r) => r.user_id === uidA)) throw new Error('User B saw User A translations!');
      return `User ${uidB.slice(0, 8)} isolated from User ${uidA.slice(0, 8)} (medicine_translations & leaflet_documents)`;
    });
  }

  console.log(`\nSummary: ${failed ? `${failed} FAILED` : 'ALL LIVE CHECKS PASSED'}`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
