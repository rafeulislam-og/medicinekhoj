/**
 * Versioned PostgreSQL migration runner for MedicineKhoj.
 * Usage: npm run supabase:migrate
 * Reads DATABASE_URL from .env.local / process.env (never logs credentials), records applied files in
 * public.schema_migrations, and runs each unapplied migration in supabase/migrations/ inside a transaction.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

for (const envFile of ['.env.local', '.env']) {
  const p = resolve(process.cwd(), envFile);
  if (existsSync(p) && typeof process.loadEnvFile === 'function') process.loadEnvFile(p);
}

const dbUrl = process.env.DATABASE_URL?.trim();
if (!dbUrl) {
  console.error('Blocked: DATABASE_URL is not set in .env.local or environment.');
  console.error('Add your new Supabase Postgres URI (Dashboard -> Connect -> Session pooler / Direct) to medicinekhoj/.env.local,');
  console.error('OR run supabase/migrations/*.sql in order inside the Supabase SQL Editor.');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: dbUrl,
  ssl: /localhost|127\.0\.0\.1/.test(dbUrl) ? false : { rejectUnauthorized: false },
});

async function main() {
  await client.connect();
  try {
    await client.query(`
      create table if not exists public.schema_migrations (
        version text primary key,
        filename text not null,
        applied_at timestamptz not null default now()
      );
      alter table public.schema_migrations enable row level security;
    `);

    const { rows } = await client.query<{ version: string }>('select version from public.schema_migrations');
    const applied = new Set(rows.map((r) => r.version));

    const dir = resolve(process.cwd(), 'supabase/migrations');
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

    let count = 0;
    for (const file of files) {
      const version = file.split('_')[0];
      if (applied.has(version)) {
        console.log(`SKIP  ${file} (already applied)`);
        continue;
      }
      const sql = readFileSync(resolve(dir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('insert into public.schema_migrations (version, filename) values ($1, $2)', [version, file]);
        await client.query('COMMIT');
        console.log(`APPLY ${file}`);
        count++;
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`, { cause: err });
      }
    }
    console.log(`Done. ${count} new migration(s) applied (${files.length} total tracked).`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
