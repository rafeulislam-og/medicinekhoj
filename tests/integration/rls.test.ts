import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeAll } from 'vitest';

const sql = (f: string) => readFileSync(resolve(process.cwd(), 'supabase/migrations', f), 'utf8');

// Minimal stand-in for Supabase's auth schema + API roles so the real migrations run unchanged.
const AUTH_STUB = `
  create schema auth;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role anon nologin; create role authenticated nologin;
  create schema storage;
  create table storage.buckets (
    id text primary key, name text not null, public boolean not null default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text not null references storage.buckets(id), name text not null
  );
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select string_to_array(name, '/') $$;
  grant usage on schema storage to anon, authenticated;
  grant select, insert, delete on storage.objects to authenticated;
  grant select on storage.buckets to anon, authenticated;
`;
const U1 = '11111111-1111-1111-1111-111111111111';
const U2 = '22222222-2222-2222-2222-222222222222';
const PH = '33333333-3333-3333-3333-333333333333';
const AD = '44444444-4444-4444-4444-444444444444';

let db: PGlite;
async function as(uid: string | null, q: string, params: any[] = []) {
  await db.exec(`set role ${uid ? 'authenticated' : 'anon'}; select set_config('request.jwt.claim.sub','${uid ?? ''}',false);`);
  try { return await db.query(q, params); } finally { await db.exec('reset role'); }
}
const fails = async (uid: string | null, q: string) => { try { await as(uid, q); return false; } catch { return true; } };

beforeAll(async () => {
  db = new PGlite();
  await db.exec(AUTH_STUB);
  await db.exec(sql('0001_schema.sql'));
  await db.exec(sql('0002_rls.sql'));
  await db.exec(sql('0003_storage.sql'));
  await db.exec(sql('0004_service_areas.sql'));
  await db.exec(`insert into auth.users (id, raw_user_meta_data) values
    ('${U1}','{"full_name":"U1"}'), ('${U2}','{"full_name":"U2"}'),
    ('${PH}','{"role":"pharmacy"}'), ('${AD}','{"role":"admin"}')`);
  await db.exec(`update profiles set role='admin' where id='${AD}'`); // admin only via manual SQL
});

describe('migrations + RLS', () => {
  it('creates profiles; self-signup cannot become admin', async () => {
    const r = await db.query<{ id: string; role: string }>('select id, role from profiles order by id');
    expect(r.rows.map((x) => x.role)).toEqual(['user', 'user', 'pharmacy', 'admin']);
  });

  it('enables RLS on every table in public schema and executes sql_editor_all_in_one.sql cleanly (including re-run idempotency)', async () => {
    const unprotected = await db.query<{ tablename: string }>(
      `select tablename from pg_tables where schemaname = 'public' and not rowsecurity`,
    );
    expect(unprotected.rows).toEqual([]);
    const bundleSql = readFileSync(resolve(process.cwd(), 'supabase/sql_editor_all_in_one.sql'), 'utf8');
    expect([...bundleSql].every((ch) => ch.charCodeAt(0) <= 127)).toBe(true);
    const fresh = new PGlite();
    await fresh.exec(AUTH_STUB);
    await fresh.exec(bundleSql); // 1st run on brand-new PostgreSQL DB
    await fresh.exec(bundleSql); // 2nd run verifies full idempotency
    const unp2 = await fresh.query<{ tablename: string }>(
      `select tablename from pg_tables where schemaname = 'public' and not rowsecurity`,
    );
    expect(unp2.rows).toEqual([]);
    const khulna = await fresh.query<{ locality: string }>(
      `select locality from public.service_areas where district = 'Khulna' order by locality`,
    );
    expect(khulna.rows.map((r) => r.locality)).toEqual(['Daulatpur', 'Khalishpur', 'Sonadanga']);
    const totalAreas = await fresh.query<{ c: number }>('select count(*)::int as c from public.service_areas');
    expect(totalAreas.rows[0].c).toBe(64);
    const migs = await fresh.query<{ version: string }>('select version from public.schema_migrations order by version');
    expect(migs.rows.map((m) => m.version)).toEqual(['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009']);
    const starter = await fresh.query<{ brand_name: string; brand_name_bn: string; verification: string; dgda_reg_no: string | null }>(
      'select brand_name, brand_name_bn, verification::text, dgda_reg_no from public.medicines',
    );
    expect(starter.rows).toHaveLength(16);
    expect(starter.rows.every((m) => m.verification === 'source_listed' && m.dgda_reg_no === null && m.brand_name_bn.length > 0)).toBe(true);
    const guides = await fresh.query<{ reviewed_at: string | null; verification: string }>(
      'select reviewed_at::text, verification::text from public.medicine_guides',
    );
    expect(guides.rows).toHaveLength(6);
    expect(guides.rows.every((g) => g.verification === 'source_listed' && g.reviewed_at === null)).toBe(true);
    await fresh.close();
  });

  it('seeds 64 Bangladesh localities across 36 districts with zero fake pharmacies', async () => {
    const areas = await as(null, 'select district, locality, lat, lng from service_areas');
    expect(areas.rows).toHaveLength(64);
    expect(new Set(areas.rows.map((r: any) => r.district)).size).toBe(36);
    expect(areas.rows.every((r: any) => r.lat >= 20.7 && r.lat <= 26.6 && r.lng >= 88 && r.lng <= 92.7)).toBe(true);
    expect((await as(null, 'select * from pharmacies')).rows).toHaveLength(0);
    expect((await as(null, 'select * from medicines')).rows).toHaveLength(0);
  });

  it('user cannot escalate own role', async () => {
    expect(await fails(U1, `update profiles set role='admin' where id='${U1}'`)).toBe(true);
    expect((await as(AD, `select role from profiles where id='${U1}'`)).rows[0]).toEqual({ role: 'user' });
  });

  it('users only see their own profile', async () => {
    expect((await as(U1, 'select id from profiles')).rows).toHaveLength(1);
    expect((await as(AD, 'select id from profiles')).rows).toHaveLength(4);
  });

  it('prescriptions are isolated between users', async () => {
    await as(U1, `insert into prescriptions (user_id, doctor_name, file_path) values ('${U1}','Dr A','${U1}/a.pdf')`);
    expect((await as(U1, 'select * from prescriptions')).rows).toHaveLength(1);
    expect((await as(U2, 'select * from prescriptions')).rows).toHaveLength(0);
    expect((await as(null, 'select * from prescriptions').catch(() => ({ rows: [] }))).rows).toHaveLength(0);
    expect(await fails(U2, `insert into prescriptions (user_id) values ('${U1}')`)).toBe(true);
    await as(U2, `update prescriptions set doctor_name='hack'`);
    expect((await as(U1, 'select doctor_name from prescriptions')).rows[0]).toEqual({ doctor_name: 'Dr A' });
    await as(U2, 'delete from prescriptions');
    expect((await as(U1, 'select * from prescriptions')).rows).toHaveLength(1);
  });

  it('rejects prescription file path outside the owner folder', async () => {
    expect(await fails(U1, `insert into prescriptions (user_id, file_path) values ('${U1}','${U2}/x.pdf')`)).toBe(true);
  });

  it('enforces private prescriptions storage bucket and folder RLS policies', async () => {
    const b = await db.query<{ public: boolean; file_size_limit: number }>(`select public, file_size_limit from storage.buckets where id='prescriptions'`);
    expect(b.rows[0]).toEqual({ public: false, file_size_limit: 10485760 });
    await as(U1, `insert into storage.objects (bucket_id, name) values ('prescriptions', '${U1}/rx1.pdf')`);
    expect(await fails(U2, `insert into storage.objects (bucket_id, name) values ('prescriptions', '${U1}/forged.pdf')`)).toBe(true);
    expect((await as(U1, `select name from storage.objects`)).rows).toHaveLength(1);
    expect((await as(U2, `select name from storage.objects`)).rows).toHaveLength(0);
    await as(U2, `delete from storage.objects where name='${U1}/rx1.pdf'`);
    expect((await as(U1, `select name from storage.objects`)).rows).toHaveLength(1);
  });

  it('writes audit logs that users cannot read or forge', async () => {
    expect((await as(U1, 'select * from audit_logs')).rows).toHaveLength(0);
    expect((await as(AD, `select * from audit_logs where table_name='prescriptions'`)).rows.length).toBeGreaterThan(0);
    expect(await fails(U1, `insert into audit_logs (action, table_name) values ('x','y')`)).toBe(true);
  });

  it('reference data: public read, admin-only write', async () => {
    await as(AD, `insert into medicine_sources (name, url) values ('DGDA','https://dgda.gov.bd')`);
    expect(await fails(U1, `insert into medicines (brand_name, generic_name, normalized_brand, normalized_generic) values ('a','b','a','b')`)).toBe(true);
    await as(AD, `insert into medicines (brand_name, generic_name, normalized_brand, normalized_generic) values ('Brand','Gen','brand','gen')`);
    expect((await as(null, 'select * from medicines')).rows).toHaveLength(1);
  });

  it('a medicine cannot be marked verified without a source', async () => {
    expect(await fails(AD, `update medicines set verification='verified'`)).toBe(true);
  });

  it('interactions require a source and ordered ingredient pair', async () => {
    expect(await fails(AD, `insert into drug_interactions (ingredient_a, ingredient_b, severity, description, source_id) values ('a','b','major','d',null)`)).toBe(true);
    expect(await fails(AD, `insert into drug_interactions (ingredient_a, ingredient_b, severity, description, source_id) select 'z','a','major','d',id from medicine_sources`)).toBe(true);
  });

  it('pharmacies: unapproved hidden from public, owner-only stock edits, no self-approval', async () => {
    await as(PH, `insert into pharmacies (id, owner_id, name, address) values ('${'5'.repeat(8)}-5555-5555-5555-555555555555','${PH}','P','Addr')`);
    expect((await as(null, 'select * from pharmacies')).rows).toHaveLength(0);
    expect((await as(PH, 'select * from pharmacies')).rows).toHaveLength(1);
    expect(await fails(U1, `insert into pharmacies (owner_id, name, address) values ('${U1}','X','Y')`)).toBe(true);
    expect(await fails(PH, `update pharmacies set approved=true`)).toBe(true);
    expect((await as(AD, 'select approved from pharmacies')).rows[0]).toEqual({ approved: false });
    await as(AD, `update pharmacies set approved=true`);
    expect((await as(null, 'select * from pharmacies')).rows).toHaveLength(1);
    await as(PH, `insert into pharmacy_stock (pharmacy_id, medicine_id) select p.id, m.id from pharmacies p, medicines m`);
    expect((await as(U1, 'select * from pharmacy_stock')).rows).toHaveLength(1);
    await as(U1, `update pharmacy_stock set status='out_of_stock'`);
    expect((await as(U1, 'select status from pharmacy_stock')).rows[0]).toEqual({ status: 'in_stock' });
  });

  it('medicine_guides RLS: public read, admin-only write/approve/reject, verified requires source', async () => {
    const medRes = await db.query<{ id: string }>('select id from medicines limit 1');
    const medId = medRes.rows[0].id;
    const srcRes = await db.query<{ id: string }>('select id from medicine_sources limit 1');
    const srcId = srcRes.rows[0].id;

    expect(await fails(null, `insert into medicine_guides (medicine_id, uses) values ('${medId}', 'anon write')`)).toBe(true);
    expect(await fails(U1, `insert into medicine_guides (medicine_id, uses) values ('${medId}', 'user write')`)).toBe(true);
    expect(await fails(PH, `insert into medicine_guides (medicine_id, uses) values ('${medId}', 'pharmacy write')`)).toBe(true);

    // Verified guide without source_id must fail DB check constraint
    expect(
      await fails(AD, `insert into medicine_guides (medicine_id, uses, verification) values ('${medId}', 'Pain', 'verified')`),
    ).toBe(true);

    await as(
      AD,
      `insert into medicine_guides (medicine_id, uses, source_id, verification) values ('${medId}', 'Fever relief', '${srcId}', 'source_listed')`,
    );
    expect((await as(null, `select verification::text from medicine_guides where medicine_id='${medId}'`)).rows[0]).toEqual({
      verification: 'source_listed',
    });

    // Apply 0005 additive review columns and verify reviewed_by / reviewed_at / source_ref persistence
    await db.exec(sql('0005_medicine_search_and_starter.sql'));
    await as(
      AD,
      `update medicine_guides set verification='verified', source_ref='WHO EML', reviewed_at='2026-12-01', reviewed_by='${AD}' where medicine_id='${medId}'`,
    );
    expect(
      (await as(null, `select verification::text, source_ref, reviewed_at::text, reviewed_by from medicine_guides where medicine_id='${medId}'`)).rows[0],
    ).toEqual({
      verification: 'verified',
      source_ref: 'WHO EML',
      reviewed_at: '2026-12-01',
      reviewed_by: AD,
    });

    // Reject / revert back to unverified clears reviewed metadata
    await as(AD, `update medicine_guides set verification='unverified', reviewed_at=null, reviewed_by=null where medicine_id='${medId}'`);
    expect((await as(null, `select verification::text, reviewed_by from medicine_guides where medicine_id='${medId}'`)).rows[0]).toEqual({
      verification: 'unverified',
      reviewed_by: null,
    });
  });

  it('isolates prescription_items, user_medicines, medicine_schedules & reminder_logs between User A and User B', async () => {
    const rxRes = await as(U1, `select id from prescriptions limit 1`);
    const rxId = (rxRes.rows[0] as { id: string }).id;

    await as(U1, `insert into prescription_items (prescription_id, medicine_text, note) values ('${rxId}', 'Napa 500 mg', '1+0+1')`);
    await as(U1, `insert into user_medicines (id, user_id, custom_name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '${U1}', 'Napa 500 mg')`);
    await as(
      U1,
      `insert into medicine_schedules (id, user_id, user_medicine_id, label, dose_note, times, days_of_week, start_date)
       values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '${U1}', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Napa 500 mg', '1+0+1', '{08:00}', '{0,1,2,3,4,5,6}', '2026-12-01')`,
    );
    await as(
      U1,
      `insert into reminder_logs (schedule_id, user_id, scheduled_for, status)
       values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '${U1}', '2026-12-01T02:00:00Z', 'taken')`,
    );

    // User B and anon see zero rows across all private tables
    expect((await as(U2, 'select * from prescription_items')).rows).toHaveLength(0);
    expect((await as(U2, 'select * from user_medicines')).rows).toHaveLength(0);
    expect((await as(U2, 'select * from medicine_schedules')).rows).toHaveLength(0);
    expect((await as(U2, 'select * from reminder_logs')).rows).toHaveLength(0);
    expect((await as(null, 'select * from medicine_schedules').catch(() => ({ rows: [] }))).rows).toHaveLength(0);

    // User B cannot attach items to User A's prescription or forge schedules/logs under User A's UID
    expect(await fails(U2, `insert into prescription_items (prescription_id, medicine_text) values ('${rxId}', 'Forged')`)).toBe(true);
    expect(
      await fails(U2, `insert into medicine_schedules (user_id, label, times, start_date) values ('${U1}', 'Forged', '{08:00}', '2026-12-01')`),
    ).toBe(true);

    // User B updates/deletes leave User A's schedule and logs untouched
    await as(U2, `update medicine_schedules set label='hacked'`);
    await as(U2, `delete from reminder_logs`);
    expect((await as(U1, 'select label from medicine_schedules')).rows[0]).toEqual({ label: 'Napa 500 mg' });
    expect((await as(U1, 'select status::text from reminder_logs')).rows).toHaveLength(1);
  });

  it('Phase 7 medicine_inventory & private medicine_photos storage: strict User A vs User B RLS, audit trail & path check', async () => {
    await db.exec(sql('0006_mediexpiry_inventory.sql'));
    const umRes = await as(U1, `select id from user_medicines limit 1`);
    const umId = (umRes.rows[0] as { id: string }).id;

    // 1. User A inserts cabinet item with private photo path
    await as(
      U1,
      `insert into medicine_inventory (id, user_id, user_medicine_id, brand_name, generic_name, strength, batch_no, expiry_date, quantity, storage_location, image_path)
       values ('cccccccc-cccc-cccc-cccc-cccccccccccc', '${U1}', '${umId}', 'Napa', 'Paracetamol', '500 mg', 'BX1', '2027-06-01', 12, 'Drawer', '${U1}/pack.png')`,
    );

    // 2. Rejects image_path outside owner folder
    expect(
      await fails(
        U1,
        `insert into medicine_inventory (user_id, user_medicine_id, expiry_date, quantity, image_path)
         values ('${U1}', '${umId}', '2027-06-01', 1, '${U2}/stolen.png')`,
      ),
    ).toBe(true);

    // 3. User B and anon see zero inventory rows and cannot update/archive/delete User A's item
    expect((await as(U2, 'select * from medicine_inventory')).rows).toHaveLength(0);
    expect((await as(null, 'select * from medicine_inventory').catch(() => ({ rows: [] }))).rows).toHaveLength(0);
    await as(U2, `update medicine_inventory set archived=true, quantity=0`);
    await as(U2, `delete from medicine_inventory`);
    expect((await as(U1, 'select quantity, archived from medicine_inventory')).rows[0]).toEqual({ quantity: 12, archived: false });

    // 4. Private medicine_photos bucket RLS enforces owner folder
    const b = await db.query<{ public: boolean; file_size_limit: number }>(
      `select public, file_size_limit from storage.buckets where id='medicine_photos'`,
    );
    expect(b.rows[0]).toEqual({ public: false, file_size_limit: 10485760 });
    await as(U1, `insert into storage.objects (bucket_id, name) values ('medicine_photos', '${U1}/pack.png')`);
    expect(await fails(U2, `insert into storage.objects (bucket_id, name) values ('medicine_photos', '${U1}/forged.png')`)).toBe(true);
    expect((await as(U2, `select name from storage.objects where bucket_id='medicine_photos'`)).rows).toHaveLength(0);

    // 5. Audit trigger recorded insert in audit_logs
    expect((await as(AD, `select * from audit_logs where table_name='medicine_inventory'`)).rows.length).toBeGreaterThan(0);
  });

  it('Phase 8 medicine_translations & private leaflet_documents storage: strict User A vs User B isolation & audit trail', async () => {
    await db.exec(sql('0007_meditranslate_documents.sql'));

    // 1. User A saves a translation linked to private leaflet document
    await as(
      U1,
      `insert into medicine_translations (id, user_id, document_title, document_path, document_mime, page_count, extraction_method, engine, engine_version, source_text, translated_text, review_status)
       values ('dddddddd-dddd-dddd-dddd-dddddddddddd', '${U1}', 'Napa Leaflet', '${U1}/leaflet.pdf', 'application/pdf', 2, 'mixed', 'libretranslate', 'libretranslate-v1', 'Pain relief', 'ব্যথা উপশম', 'machine_draft')`,
    );

    // 2. Rejects document_path outside owner folder
    expect(
      await fails(
        U1,
        `insert into medicine_translations (user_id, document_path, source_text, translated_text)
         values ('${U1}', '${U2}/stolen.pdf', 'x', 'y')`,
      ),
    ).toBe(true);

    // 3. User B and anon see 0 translations and cannot modify/delete User A's record
    expect((await as(U2, 'select * from medicine_translations')).rows).toHaveLength(0);
    expect((await as(null, 'select * from medicine_translations').catch(() => ({ rows: [] }))).rows).toHaveLength(0);
    await as(U2, `update medicine_translations set review_status='user_reviewed'`);
    await as(U2, `delete from medicine_translations`);
    expect((await as(U1, 'select review_status from medicine_translations')).rows[0]).toEqual({ review_status: 'machine_draft' });

    // 4. Private leaflet_documents bucket enforces 10MB private per-user folder RLS
    const b = await db.query<{ public: boolean; file_size_limit: number }>(
      `select public, file_size_limit from storage.buckets where id='leaflet_documents'`,
    );
    expect(b.rows[0]).toEqual({ public: false, file_size_limit: 10485760 });
    await as(U1, `insert into storage.objects (bucket_id, name) values ('leaflet_documents', '${U1}/leaflet.pdf')`);
    expect(await fails(U2, `insert into storage.objects (bucket_id, name) values ('leaflet_documents', '${U1}/forged.pdf')`)).toBe(true);
    expect((await as(U2, `select name from storage.objects where bucket_id='leaflet_documents'`)).rows).toHaveLength(0);

    // 5. Audit trigger recorded insert in audit_logs
    expect((await as(AD, `select * from audit_logs where table_name='medicine_translations'`)).rows.length).toBeGreaterThan(0);
  });

  it('Phase 9 MediSafe safety_checks, drug_interactions enrichment & medicine_comparisons: strict User A vs User B isolation & audit trail', async () => {
    await db.exec(sql('0008_medisafe_medicompare.sql'));

    // 1. Existing verified drug_interactions rows received Bangla description_bn while staying source-listed (reviewed_at IS NULL)
    const ints = await as(U1, `select ingredient_a, ingredient_b, description_bn, evidence_level, reviewed_at from public.drug_interactions order by ingredient_a`);
    expect(ints.rows).toHaveLength(3);
    expect(ints.rows.every((r: any) => typeof r.description_bn === 'string' && r.description_bn.length > 0 && r.evidence_level === 'confirmed' && r.reviewed_at === null)).toBe(true);

    // 2. Non-admin users cannot insert unverified or forged drug_interactions
    expect(
      await fails(
        U1,
        `insert into public.drug_interactions (ingredient_a, ingredient_b, severity, description, verified)
         values ('paracetamol', 'vitamin c', 'major', 'forged', true)`,
      ),
    ).toBe(true);

    // 3. User A saves a private safety check in safety_checks; User B and anon see 0 rows and cannot forge/mutate/delete
    await as(
      U1,
      `insert into public.safety_checks (id, user_id, title, unknown_medicines, summary)
       values ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '${U1}', 'Evening routine', array['Herbal Tea'], '{"confirmedCount": 1}'::jsonb)`,
    );
    expect(
      await fails(
        U1,
        `insert into public.safety_checks (user_id, title) values ('${U2}', 'Cross-user spoof')`,
      ),
    ).toBe(true);
    expect((await as(U2, 'select * from public.safety_checks')).rows).toHaveLength(0);
    expect((await as(null, 'select * from public.safety_checks').catch(() => ({ rows: [] }))).rows).toHaveLength(0);
    await as(U2, `update public.safety_checks set title='Tampered'`);
    await as(U2, `delete from public.safety_checks`);
    expect((await as(U1, 'select title from public.safety_checks')).rows[0]).toEqual({ title: 'Evening routine' });

    // 4. User A saves a private medicine_comparisons row; User B and anon see 0 rows and cannot mutate/delete
    await as(
      U1,
      `insert into public.medicine_comparisons (id, user_id, title, medicine_ids)
       values ('ffffffff-ffff-ffff-ffff-ffffffffffff', '${U1}', 'Napa check', array['11111111-1111-1111-1111-111111111111'::uuid, '22222222-2222-2222-2222-222222222222'::uuid])`,
    );
    expect((await as(U2, 'select * from public.medicine_comparisons')).rows).toHaveLength(0);
    expect((await as(null, 'select * from public.medicine_comparisons').catch(() => ({ rows: [] }))).rows).toHaveLength(0);
    await as(U2, `delete from public.medicine_comparisons`);
    expect((await as(U1, 'select title from public.medicine_comparisons')).rows).toHaveLength(1);

    // 5. Audit triggers record both tables
    expect((await as(AD, `select * from audit_logs where table_name='safety_checks'`)).rows.length).toBeGreaterThan(0);
    expect((await as(AD, `select * from audit_logs where table_name='medicine_comparisons'`)).rows.length).toBeGreaterThan(0);
  });

  it('sql_editor_phase9_medisafe_compare.sql applies cleanly and idempotently on exact 0001-0007 schema while preserving data and RLS', async () => {
    const phase9Sql = readFileSync(resolve(process.cwd(), 'supabase/sql_editor_phase9_medisafe_compare.sql'), 'utf8');
    expect([...phase9Sql].every((ch) => ch.charCodeAt(0) <= 127)).toBe(true);

    const migDb = new PGlite();
    await migDb.exec(AUTH_STUB);
    await migDb.exec(`
      create table public.schema_migrations (
        version text primary key,
        filename text not null,
        applied_at timestamptz not null default now()
      );
    `);

    const baseMigrations = [
      '0001_schema.sql',
      '0002_rls.sql',
      '0003_storage.sql',
      '0004_service_areas.sql',
      '0005_medicine_search_and_starter.sql',
      '0006_mediexpiry_inventory.sql',
      '0007_meditranslate_documents.sql',
    ];
    for (const f of baseMigrations) {
      await migDb.exec(sql(f));
      await migDb.query('insert into public.schema_migrations (version, filename) values ($1, $2)', [f.split('_')[0], f]);
    }
    await migDb.exec(`
      alter table public.schema_migrations enable row level security;
      create policy admin_read_migrations on public.schema_migrations for select using (public.is_admin());
      insert into auth.users (id, raw_user_meta_data) values
        ('${U1}','{"full_name":"U1"}'),
        ('${U2}','{"full_name":"U2"}'),
        ('${AD}','{"role":"admin"}');
      update public.profiles set role='admin' where id='${AD}';
    `);

    const runAs = async (uid: string | null, q: string) => {
      await migDb.exec(`set role ${uid ? 'authenticated' : 'anon'}; select set_config('request.jwt.claim.sub','${uid ?? ''}',false);`);
      try { return await migDb.query(q); } finally { await migDb.exec('reset role'); }
    };

    // Preserve pre-existing user comparison row prior to running Phase 9 migration
    const seedMedIds = (await migDb.query<{ id: string }>('select id from public.medicines order by id limit 2')).rows.map((r) => r.id);
    expect(seedMedIds).toHaveLength(2);
    await runAs(
      U1,
      `insert into public.medicine_comparisons (id, user_id, medicine_ids)
       values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '${U1}', array['${seedMedIds[0]}'::uuid, '${seedMedIds[1]}'::uuid])`,
    );

    // Execute standalone SQL Editor script twice (verifies schema_migrations.filename + transactional idempotency)
    await migDb.exec(phase9Sql);
    await migDb.exec(phase9Sql);

    // 1. Verify schema_migrations recorded version 0008 with filename column
    const migRows = (await migDb.query<{ version: string; filename: string }>(
      'select version, filename from public.schema_migrations order by version',
    )).rows;
    expect(migRows).toHaveLength(8);
    expect(migRows[7]).toEqual({ version: '0008', filename: '0008_medisafe_medicompare.sql' });

    // 2. Existing reference + user data preserved
    expect((await migDb.query<{ c: number }>('select count(*)::int as c from public.medicines')).rows[0].c).toBe(16);
    expect((await migDb.query<{ c: number }>('select count(*)::int as c from public.medicine_guides')).rows[0].c).toBe(6);
    const ints = (await migDb.query<{ description_bn: string | null; reviewed_at: string | null; evidence_level: string }>(
      'select description_bn, reviewed_at::text, evidence_level from public.drug_interactions',
    )).rows;
    expect(ints).toHaveLength(3);
    expect(ints.every((r) => Boolean(r.description_bn) && r.reviewed_at === null && r.evidence_level === 'confirmed')).toBe(true);
    expect((await runAs(U1, 'select id, title from public.medicine_comparisons')).rows).toEqual([
      { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', title: null },
    ]);

    // 3. RLS remains enabled on all public tables and enforces User A vs User B isolation on safety_checks & medicine_comparisons
    const unprotected = (await migDb.query<{ tablename: string }>(
      `select tablename from pg_tables where schemaname = 'public' and not rowsecurity`,
    )).rows;
    expect(unprotected).toEqual([]);
    await runAs(U1, `insert into public.safety_checks (user_id, title) values ('${U1}', 'Post-migration check')`);
    expect((await runAs(U2, 'select * from public.safety_checks')).rows).toHaveLength(0);
    expect((await runAs(U2, 'select * from public.medicine_comparisons')).rows).toHaveLength(0);
    expect((await runAs(null, 'select * from public.safety_checks')).rows).toHaveLength(0);

    await migDb.close();
  });

  it('Phase 10 sql_editor_phase10_pharmacy_onboarding.sql applies idempotently on exact 0001-0008 schema, preserves data, and enforces owner/admin RLS', async () => {
    const p10Sql = readFileSync(resolve(process.cwd(), 'supabase/sql_editor_phase10_pharmacy_onboarding.sql'), 'utf8');
    expect([...p10Sql].every((ch) => ch.charCodeAt(0) <= 127)).toBe(true);

    const PH2 = '55555555-5555-5555-5555-555555555555';
    const migDb = new PGlite();
    await migDb.exec(AUTH_STUB);
    await migDb.exec(`
      create table public.schema_migrations (
        version text primary key,
        filename text not null,
        applied_at timestamptz not null default now()
      );
    `);

    const baseMigrations = [
      '0001_schema.sql',
      '0002_rls.sql',
      '0003_storage.sql',
      '0004_service_areas.sql',
      '0005_medicine_search_and_starter.sql',
      '0006_mediexpiry_inventory.sql',
      '0007_meditranslate_documents.sql',
      '0008_medisafe_medicompare.sql',
    ];
    for (const f of baseMigrations) {
      await migDb.exec(sql(f));
      await migDb.query('insert into public.schema_migrations (version, filename) values ($1, $2)', [f.split('_')[0], f]);
    }
    await migDb.exec(`
      alter table public.schema_migrations enable row level security;
      create policy admin_read_migrations on public.schema_migrations for select using (public.is_admin());
      insert into auth.users (id, raw_user_meta_data) values
        ('${U1}','{"full_name":"U1"}'),
        ('${PH}','{"role":"pharmacy"}'),
        ('${PH2}','{"role":"pharmacy"}'),
        ('${AD}','{"role":"admin"}');
      update public.profiles set role='admin' where id='${AD}';
    `);

    const runAs = async (uid: string | null, q: string) => {
      await migDb.exec(`set role ${uid ? 'authenticated' : 'anon'}; select set_config('request.jwt.claim.sub','${uid ?? ''}',false);`);
      try { return await migDb.query(q); } finally { await migDb.exec('reset role'); }
    };
    const failsAs = async (uid: string | null, q: string) => { try { await runAs(uid, q); return false; } catch { return true; } };

    // Pre-existing pharmacy row prior to 0009 migration
    await runAs(
      PH,
      `insert into public.pharmacies (id, owner_id, name, address, approved)
       values ('99999999-9999-9999-9999-999999999999', '${PH}', 'Dhanmondi Legacy Pharmacy', 'Road 27, Dhaka', false)`,
    );

    // Execute transactional SQL Editor file twice to confirm safety and idempotency
    await migDb.exec(p10Sql);
    await migDb.exec(p10Sql);

    // 1. schema_migrations recorded 0009 using filename column alongside 0001-0008
    const migRows = (await migDb.query<{ version: string; filename: string }>(
      'select version, filename from public.schema_migrations order by version',
    )).rows;
    expect(migRows.map((m) => m.version)).toEqual(['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009']);
    expect(migRows[8]).toEqual({ version: '0009', filename: '0009_pharmacy_onboarding.sql' });

    // 2. Pre-existing pharmacy preserved intact with new additive columns defaulted
    const existing = (await runAs(
      PH,
      `select name, address, opening_hours, license_no, verification_note, updated_at is not null as has_updated_at, approved
       from public.pharmacies where id='99999999-9999-9999-9999-999999999999'`,
    )).rows[0];
    expect(existing).toEqual({
      name: 'Dhanmondi Legacy Pharmacy',
      address: 'Road 27, Dhaka',
      opening_hours: null,
      license_no: null,
      verification_note: null,
      has_updated_at: true,
      approved: false,
    });

    // 3. Owner PH can update own unapproved pharmacy and submit a new one with 0009 fields
    await runAs(
      PH,
      `update public.pharmacies
       set opening_hours='9 AM - 10 PM', license_no='DGDA-TEST-101', verification_note='Trade license verified'
       where id='99999999-9999-9999-9999-999999999999'`,
    );

    // 4. Unauthorized access & self-approval remain strictly blocked
    expect(await failsAs(PH, `update public.pharmacies set approved=true where id='99999999-9999-9999-9999-999999999999'`)).toBe(true);
    expect(await failsAs(U1, `insert into public.pharmacies (owner_id, name, address, approved) values ('${U1}', 'Fake', 'Fake', false)`)).toBe(true);
    expect(await failsAs(PH2, `insert into public.pharmacies (owner_id, name, address, approved) values ('${PH}', 'Spoof', 'Addr', false)`)).toBe(true);
    expect((await runAs(PH2, `select * from public.pharmacies where id='99999999-9999-9999-9999-999999999999'`)).rows).toHaveLength(0);
    await runAs(PH2, `update public.pharmacies set license_no='HIJACK' where id='99999999-9999-9999-9999-999999999999'`);
    await runAs(PH2, `delete from public.pharmacies where id='99999999-9999-9999-9999-999999999999'`);
    expect((await runAs(null, `select * from public.pharmacies where id='99999999-9999-9999-9999-999999999999'`)).rows).toHaveLength(0);

    // 5. Admin approves -> anon sees listing with 0009 columns; PH can update hours without touching approved; PH2 still blocked
    await runAs(AD, `update public.pharmacies set approved=true where id='99999999-9999-9999-9999-999999999999'`);
    await runAs(PH, `update public.pharmacies set opening_hours='8 AM - 11 PM' where id='99999999-9999-9999-9999-999999999999'`);
    await runAs(PH2, `update public.pharmacies set opening_hours='TAMPERED' where id='99999999-9999-9999-9999-999999999999'`);
    const pub = (await runAs(null, `select opening_hours, license_no, verification_note, approved from public.pharmacies where id='99999999-9999-9999-9999-999999999999'`)).rows;
    expect(pub).toEqual([
      {
        opening_hours: '8 AM - 11 PM',
        license_no: 'DGDA-TEST-101',
        verification_note: 'Trade license verified',
        approved: true,
      },
    ]);

    // 6. All public tables maintain RLS
    expect((await migDb.query(`select tablename from pg_tables where schemaname='public' and not rowsecurity`)).rows).toEqual([]);
    await migDb.close();
  });

  it('executes sql_editor_phase11_clinical_repair.sql (0010) idempotently, preserves reviewed monographs & RLS', async () => {
    const p11Sql = readFileSync(resolve(process.cwd(), 'supabase/sql_editor_phase11_clinical_repair.sql'), 'utf8');
    expect([...p11Sql].every((ch) => ch.charCodeAt(0) <= 127)).toBe(true);

    const migDb = new PGlite();
    await migDb.exec(AUTH_STUB);
    const baseBundle = readFileSync(resolve(process.cwd(), 'supabase/sql_editor_all_in_one.sql'), 'utf8');
    await migDb.exec(baseBundle);

    await migDb.exec(`insert into auth.users (id, raw_user_meta_data) values ('${U1}','{"full_name":"U1"}'), ('${AD}','{"role":"admin"}')`);
    await migDb.exec(`update public.profiles set role='admin' where id='${AD}'`);

    const runAs = async (uid: string | null, q: string) => {
      await migDb.exec(`set role ${uid ? 'authenticated' : 'anon'}; select set_config('request.jwt.claim.sub','${uid ?? ''}',false);`);
      try { return await migDb.query(q); } finally { await migDb.exec('reset role'); }
    };
    const failsAs = async (uid: string | null, q: string) => { try { await runAs(uid, q); return false; } catch { return true; } };

    // Snapshot pre-existing 3 interactions + simulate 1 admin pharmacist-reviewed guide row prior to 0010
    const beforeInteractions = (await migDb.query(
      `select id, ingredient_a, ingredient_b, severity::text, description, description_bn, evidence_level, source_id, source_ref, verified, reviewed_at, reviewed_by
       from public.drug_interactions order by ingredient_a, ingredient_b`,
    )).rows;
    expect(beforeInteractions).toHaveLength(3);

    await runAs(
      AD,
      `update public.medicine_guides
       set verification='verified', reviewed_at='2026-05-01', reviewed_by='${AD}', uses='Pharmacist-curated pain/fever note.'
       where medicine_id = (select id from public.medicines where normalized_brand='napa' and dosage_form='Tablet' limit 1)`,
    );
    const policiesBefore = (await migDb.query(
      `select tablename, policyname, cmd from pg_policies where schemaname='public' order by tablename, policyname`,
    )).rows;

    // Execute 0010 repair script twice to confirm idempotency
    await migDb.exec(p11Sql);
    await migDb.exec(p11Sql);

    // 1. schema_migrations recorded 0010 via filename column
    const migs = (await migDb.query<{ version: string; filename: string }>(
      `select version, filename from public.schema_migrations where version='0010'`,
    )).rows;
    expect(migs).toEqual([{ version: '0010', filename: '0010_clinical_guides_and_interactions.sql' }]);

    // 2. All 16 medicines have authoritative source references, zero duplicates, and imported rows are never falsely reviewed
    const guides = (await runAs(
      null,
      `select m.brand_name, g.medicine_id, g.verification::text, g.reviewed_at::text, g.reviewed_by::text, g.source_id, g.source_ref, g.uses
       from public.medicine_guides g
       join public.medicines m on m.id = g.medicine_id
       order by m.brand_name`,
    )).rows as any[];
    expect(guides).toHaveLength(16);
    expect(new Set(guides.map((g) => g.medicine_id)).size).toBe(16);
    expect(guides.every((g) => Boolean(g.source_id) && typeof g.source_ref === 'string' && g.source_ref.length >= 10)).toBe(true);

    const napaGuide = guides.find((g) => g.brand_name === 'Napa' && g.uses === 'Pharmacist-curated pain/fever note.');
    expect(napaGuide).toBeTruthy();
    expect(napaGuide.verification).toBe('verified');
    expect(napaGuide.reviewed_at).toBe('2026-05-01');

    const importedGuides = guides.filter((g) => g.uses !== 'Pharmacist-curated pain/fever note.');
    expect(importedGuides).toHaveLength(15);
    expect(importedGuides.every((g) => g.verification === 'source_listed' && g.reviewed_at === null && g.reviewed_by === null)).toBe(true);

    // 3. Existing 3 interactions remain byte-for-byte unchanged + 6 new NLM/DailyMed interactions added cleanly (9 total)
    const ints = (await runAs(
      null,
      `select id, ingredient_a, ingredient_b, severity::text, description, description_bn, evidence_level, source_id, source_ref, verified, reviewed_at, reviewed_by
       from public.drug_interactions order by ingredient_a, ingredient_b`,
    )).rows as any[];
    expect(ints).toHaveLength(9);
    expect(new Set(ints.map((i) => `${i.ingredient_a}|${i.ingredient_b}`)).size).toBe(9);
    expect(ints.every((i) => i.verified === true && Boolean(i.source_id) && Boolean(i.source_ref) && typeof i.description_bn === 'string' && i.description_bn.length > 0 && i.reviewed_at === null && i.reviewed_by === null)).toBe(true);

    for (const orig of beforeInteractions as any[]) {
      const current = ints.find((x) => x.id === orig.id);
      expect(current).toEqual(orig);
    }

    const evidenceMap = Object.fromEntries(ints.map((i) => [`${i.ingredient_a}|${i.ingredient_b}`, i.evidence_level]));
    expect(evidenceMap['clopidogrel|omeprazole']).toBe('confirmed');
    expect(evidenceMap['clopidogrel|esomeprazole']).toBe('confirmed');
    expect(evidenceMap['ketoconazole|omeprazole']).toBe('confirmed');
    expect(evidenceMap['esomeprazole|ketoconazole']).toBe('confirmed');
    expect(evidenceMap['esomeprazole|omeprazole']).toBe('potential');
    expect(evidenceMap['cetirizine dihydrochloride|fexofenadine hydrochloride']).toBe('potential');

    // 4. Existing RLS policies untouched and ordinary users remain blocked from tampering
    const policiesAfter = (await migDb.query(
      `select tablename, policyname, cmd from pg_policies where schemaname='public' order by tablename, policyname`,
    )).rows;
    expect(policiesAfter).toEqual(policiesBefore);

    await runAs(U1, `update public.medicine_guides set verification='verified'`);
    const guidesAfterTamper = (await runAs(null, `select verification::text from public.medicine_guides where uses <> 'Pharmacist-curated pain/fever note.'`)).rows;
    expect(guidesAfterTamper.every((g: any) => g.verification === 'source_listed')).toBe(true);
    await runAs(U1, `delete from public.drug_interactions`);
    expect((await runAs(null, `select id from public.drug_interactions`)).rows).toHaveLength(9);
    expect(await failsAs(U1, `insert into public.drug_interactions (ingredient_a, ingredient_b, severity, description, source_id) values ('a','b','minor','fake',(select id from public.medicine_sources limit 1))`)).toBe(true);
    expect((await migDb.query(`select tablename from pg_tables where schemaname='public' and not rowsecurity`)).rows).toEqual([]);
    await migDb.close();
  });
});



