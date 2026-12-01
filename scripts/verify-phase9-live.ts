/**
 * Read-only live Supabase verifier for Phase 9 MediSafe + MediCompare (0008_medisafe_medicompare.sql).
 * Usage: npm run supabase:verify-safe-compare
 * Verifies live post-0008 columns, schema_migrations.filename protection, 3 intact verified interactions,
 * safety_checks & medicine_comparisons RLS isolation, and optional dual-user isolation.
 * Never prints credentials and never inserts fake clinical or personal data.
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

async function main() {
  await check('1. schema_migrations uses filename column & 0008 query is schema-valid and RLS-protected', async () => {
    const { data, error } = await sb
      .from('schema_migrations')
      .select('version,filename,applied_at')
      .eq('version', '0008');
    if (error) throw new Error(`${error.code ?? 'ERR'}: ${error.message}`);
    if ((data ?? []).length !== 0) {
      throw new Error(`Expected 0 rows visible to anon on schema_migrations, got ${data!.length}`);
    }
    return 'schema_migrations(version,filename,applied_at) schema valid; admin_read_migrations hides rows from anon';
  });

  await check('2. drug_interactions 0008 columns & 3 verified NLM pairs intact with Bangla descriptions', async () => {
    const { data, error } = await sb
      .from('drug_interactions')
      .select('id,ingredient_a,ingredient_b,severity,description,description_bn,evidence_level,source_id,source_ref,verified,reviewed_at,reviewed_by')
      .order('ingredient_a');
    if (error) throw new Error(`${error.code ?? 'ERR'}: ${error.message}`);
    const rows = data ?? [];
    if (rows.length !== 3) {
      throw new Error(`Expected 3 verified drug_interactions rows, got ${rows.length}`);
    }
    const pairs = rows.map((r) => `${r.ingredient_a}|${r.ingredient_b}`);
    const expectedPairs = ['amlodipine|simvastatin', 'azithromycin|warfarin', 'caffeine|ciprofloxacin'];
    if (JSON.stringify(pairs) !== JSON.stringify(expectedPairs)) {
      throw new Error(`Unexpected interaction pairs: ${pairs.join(', ')}`);
    }
    for (const r of rows) {
      if (!r.verified || !r.source_id) throw new Error(`Pair ${r.ingredient_a}|${r.ingredient_b} missing verified/source_id`);
      if (!r.description_bn || !r.description_bn.trim()) {
        throw new Error(`Pair ${r.ingredient_a}|${r.ingredient_b} missing description_bn backfill`);
      }
      if (r.evidence_level !== 'confirmed') {
        throw new Error(`Pair ${r.ingredient_a}|${r.ingredient_b} unexpected evidence_level=${r.evidence_level}`);
      }
      if (r.reviewed_at !== null || r.reviewed_by !== null) {
        throw new Error(`Pair ${r.ingredient_a}|${r.ingredient_b} unexpectedly marked reviewed`);
      }
    }

    const anonIns = await sb.from('drug_interactions').insert({
      ingredient_a: 'ibuprofen',
      ingredient_b: 'paracetamol',
      severity: 'minor',
      description: 'probe',
      source_id: rows[0].source_id,
      verified: true,
    });
    if (!anonIns.error) throw new Error('Anonymous INSERT unexpectedly succeeded on drug_interactions!');
    return '3/3 NLM pairs intact with description_bn + evidence_level=confirmed + reviewed_at=null; anon INSERT denied';
  });

  await check('3. medicines.release_mechanism exists & live starter catalogue/ingredients/guides intact', async () => {
    const [medRes, ingRes, guideRes] = await Promise.all([
      sb.from('medicines').select('id,brand_name,generic_name,release_mechanism,price_bdt,verification'),
      sb.from('medicine_ingredients').select('id'),
      sb.from('medicine_guides').select('id,verification,reviewed_at'),
    ]);
    if (medRes.error) throw new Error(`medicines: ${medRes.error.message}`);
    if (ingRes.error) throw new Error(`medicine_ingredients: ${ingRes.error.message}`);
    if (guideRes.error) throw new Error(`medicine_guides: ${guideRes.error.message}`);
    const meds = medRes.data ?? [];
    const ings = ingRes.data ?? [];
    const guides = guideRes.data ?? [];
    if (meds.length !== 16 || ings.length !== 18 || guides.length !== 6) {
      throw new Error(`Unexpected live coverage: medicines=${meds.length}, ingredients=${ings.length}, guides=${guides.length}`);
    }
    return `release_mechanism column live; coverage: ${meds.length} medicines, ${ings.length} ingredients, ${guides.length} guides`;
  });

  await check('4. safety_checks table exists with all columns & strict anonymous read/write RLS denial', async () => {
    const sel = await sb
      .from('safety_checks')
      .select('id,user_id,title,medicine_ids,unknown_medicines,summary,created_at')
      .limit(5);
    if (sel.error) throw new Error(`${sel.error.code ?? 'ERR'}: ${sel.error.message}`);
    if ((sel.data ?? []).length > 0) throw new Error(`safety_checks leaked ${sel.data!.length} rows to anon!`);

    const ins = await sb.from('safety_checks').insert({
      user_id: '00000000-0000-0000-0000-000000000001',
      title: 'Anon probe',
      medicine_ids: [],
      unknown_medicines: ['Probe'],
      summary: { test: true },
    });
    if (!ins.error) throw new Error('Anonymous INSERT unexpectedly succeeded on safety_checks!');

    const badUuid = await sb.from('safety_checks').select('id').eq('user_id', 'not-a-uuid').limit(1);
    if (!badUuid.error) throw new Error('Expected UUID validation error on invalid user_id filter');

    return `7/7 columns live, 0 anon rows, INSERT rejected ("${ins.error.message}")`;
  });

  await check('5. medicine_comparisons.title column exists & strict anonymous read/write RLS denial', async () => {
    const sel = await sb
      .from('medicine_comparisons')
      .select('id,user_id,title,medicine_ids,created_at')
      .limit(5);
    if (sel.error) throw new Error(`${sel.error.code ?? 'ERR'}: ${sel.error.message}`);
    if ((sel.data ?? []).length > 0) throw new Error(`medicine_comparisons leaked ${sel.data!.length} rows to anon!`);

    const ins = await sb.from('medicine_comparisons').insert({
      user_id: '00000000-0000-0000-0000-000000000001',
      title: 'Anon probe',
      medicine_ids: [
        '00000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000002',
      ],
    });
    if (!ins.error) throw new Error('Anonymous INSERT unexpectedly succeeded on medicine_comparisons!');

    return `5/5 columns live (title present), 0 anon rows, INSERT rejected ("${ins.error.message}")`;
  });

  const emailA = process.env.TEST_USER_A_EMAIL;
  const passA = process.env.TEST_USER_A_PASSWORD;
  const emailB = process.env.TEST_USER_B_EMAIL;
  const passB = process.env.TEST_USER_B_PASSWORD;
  if (!emailA || !passA || !emailB || !passB) {
    console.log(
      'SKIP  6. Live authenticated User A vs User B isolation on safety_checks & medicine_comparisons — no TEST_USER_A_* / TEST_USER_B_* creds in env (verified against 0001-0008 SQL in tests/integration/rls.test.ts)',
    );
  } else {
    await check('6. Live authenticated User A vs User B isolation on safety_checks & medicine_comparisons', async () => {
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
      const [chkB, cmpB] = await Promise.all([
        cB.from('safety_checks').select('user_id'),
        cB.from('medicine_comparisons').select('user_id'),
      ]);
      if ((chkB.data ?? []).some((r) => r.user_id === uidA)) throw new Error('User B saw User A safety_checks!');
      if ((cmpB.data ?? []).some((r) => r.user_id === uidA)) throw new Error('User B saw User A medicine_comparisons!');
      return `User ${uidB.slice(0, 8)} isolated from User ${uidA.slice(0, 8)} (safety_checks & medicine_comparisons)`;
    });
  }

  console.log(`\nSummary: ${failed ? `${failed} FAILED` : 'ALL LIVE CHECKS PASSED'}`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
