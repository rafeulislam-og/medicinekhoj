/**
 * Combines supabase/migrations/*.sql into a single 7-bit-ASCII, idempotent transactional SQL Editor script:
 * supabase/sql_editor_all_in_one.sql
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(process.cwd(), 'supabase/migrations');
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

const versions = files.map((f) => `  ('${f.split('_')[0]}', '${f}')`).join(',\n');

const sql = [
  '-- MedicineKhoj: Complete Transactional Setup (Migrations 0001-0009)',
  '-- Target project: mqcqtycbljbwkiukoswg',
  '-- IMPORTANT: In Supabase SQL Editor, click inside the editor AFTER pasting so NO partial text',
  '-- is highlighted (otherwise Supabase runs only the selected lines instead of the whole file).',
  '',
  'BEGIN;',
  '',
  'create table if not exists public.schema_migrations (',
  '  version text primary key,',
  '  filename text not null,',
  '  applied_at timestamptz not null default now()',
  ');',
  '',
  ...files.map(
    (f) =>
      `-- ======================================================\n-- ${f}\n-- ======================================================\n${readFileSync(resolve(dir, f), 'utf8').replace(/\r\n/g, '\n').trim()}\n`,
  ),
  '-- Enable RLS on migration tracking table (admin read-only)',
  'alter table public.schema_migrations enable row level security;',
  'drop policy if exists admin_read_migrations on public.schema_migrations;',
  'create policy admin_read_migrations on public.schema_migrations for select using (public.is_admin());',
  '',
  '-- Record applied migration versions',
  'insert into public.schema_migrations (version, filename) values',
  versions,
  'on conflict (version) do nothing;',
  '',
  "notify pgrst, 'reload schema';",
  '',
  'COMMIT;',
  '',
].join('\n');

for (let i = 0; i < sql.length; i++) {
  if (sql.charCodeAt(i) > 127) {
    throw new Error(`Non-ASCII character U+${sql.charCodeAt(i).toString(16)} at index ${i}`);
  }
}

const out = resolve(process.cwd(), 'supabase/sql_editor_all_in_one.sql');
writeFileSync(out, sql, 'utf8');
console.log(`Wrote ${out} (${sql.length} ASCII bytes from ${files.length} migrations)`);
