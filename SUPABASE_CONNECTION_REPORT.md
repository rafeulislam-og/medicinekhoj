# MedicineKhoj — Supabase Connection & Migration Report

**Date:** 2026-11-30  
**Project Folder:** `i:\MedicineKhoj\medicinekhoj`

---

## 1. Frontend Framework & Environment Configuration

- **Framework Inspected:** **Vite 8.4 + React 19 + TypeScript** (`medicinekhoj/`), which exposes only `VITE_`-prefixed variables to browser code.
- **Configured Environment Variable Names ([`src/lib/supabase.ts`](file:///i:/MedicineKhoj/medicinekhoj/src/lib/supabase.ts), [`.env.example`](file:///i:/MedicineKhoj/medicinekhoj/.env.example), [`.env.local`](file:///i:/MedicineKhoj/medicinekhoj/.env.local)):**
  - `VITE_SUPABASE_URL` — New Supabase Project URL (`https://<project-ref>.supabase.co`).
  - `VITE_SUPABASE_PUBLISHABLE_KEY` — Primary Supabase Publishable Key (`sb_publishable_...`).
  - Automatic aliases also supported: `VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY` (Supabase Dashboard Vite snippet) and `VITE_SUPABASE_ANON_KEY` (legacy anon JWT).
  - CLI-only variables (never exposed to browser): `DATABASE_URL` (for `npm run supabase:migrate`) and `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` (for `scripts/import-medicines.ts`).
- **Secret-Key Leak Protection (Task 8):**
  - `.gitignore` excludes `.env` and `.env.*` (except `.env.example`).
  - `isForbiddenSecretKey()` in `src/lib/supabase.ts` inspects every `VITE_` variable and **throws a hard security error** if a `sb_secret_...` key or `service_role` JWT is accidentally placed in a client-exposed variable (verified by unit test).

---

## 2. Local Environment Inspection Result (Honest Status)

A full check of workspace files (`I:\MedicineKhoj` and `I:\MedicineKhoj\medicinekhoj`) and Windows `User`, `Machine`, and `Process` environment variables found **no `.env` / `.env.local` file or OS environment variables containing a Supabase Project URL or Publishable Key yet** (only `.env.example` with placeholders existed).

- A git-ignored [`medicinekhoj/.env.local`](file:///i:/MedicineKhoj/medicinekhoj/.env.local) file has been created with the exact variable slots ready for your new Supabase credentials.
- **No live connection success is claimed** while [`medicinekhoj/.env.local`](file:///i:/MedicineKhoj/medicinekhoj/.env.local) awaits your Project URL and Publishable Key.

---

## 3. Versioned Migrations, Auth, Private Storage & RLS

- **Versioned SQL Migrations (`supabase/migrations/` + `supabase/config.toml`):**
  1. `0001_schema.sql` — Normalized 19-table schema, `unique nulls not distinct (name, url)` on `medicine_sources`, `verified_needs_source` constraint, `handle_new_user()` & `protect_role()` triggers, `audit_logs` triggers.
  2. `0002_rls.sql` — Row-Level Security across all tables (owner-only personal records, admin-only reference writes, pharmacy approval & owner stock policies, read-only admin audit logs).
  3. `0003_storage.sql` — Idempotent private `prescriptions` bucket (`public = false`, `10 MB` limit, JPEG/PNG/WebP/PDF allow-list) and `<user_id>/...` folder policies (`rx_select_own`, `rx_insert_own`, `rx_delete_own`).
  4. `0004_service_areas.sql` — Revalidated **64 Bangladesh localities across 36 districts** (zero fake pharmacies or medicines).
- **Automated Migration & Verification Runners:**
  - `npm run supabase:migrate` ([`scripts/migrate-supabase.ts`](file:///i:/MedicineKhoj/medicinekhoj/scripts/migrate-supabase.ts)): Connects via `DATABASE_URL`, creates `public.schema_migrations`, and applies each unapplied migration transactionally.
  - `npm run supabase:verify` ([`scripts/verify-supabase.ts`](file:///i:/MedicineKhoj/medicinekhoj/scripts/verify-supabase.ts)): Uses `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` (without printing keys) to test `/auth/v1/settings`, live table queries (`64` localities / `36` districts), anonymous RLS blocks on private/admin tables, and private `prescriptions` Storage bucket protection.
- **Offline PostgreSQL Verification Executed (`npm test` — `31/31` Passed):**
  - `19/19` unit tests (including `sb_publishable_*` resolution & `sb_secret_*` / `service_role` rejection).
  - `12/12` PostgreSQL integration tests in PGlite running `0001`–`0004` (including `storage.buckets` + `storage.objects` per-user folder RLS isolation).

---

## 4. Two-Step Handoff to Complete Live Connection

1. Open git-ignored [`medicinekhoj/.env.local`](file:///i:/MedicineKhoj/medicinekhoj/.env.local) and paste your **new** Supabase project values:
   - `VITE_SUPABASE_URL=https://<your-new-project-ref>.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...`
   - *(To let me execute the SQL migrations automatically from the terminal)* also paste `DATABASE_URL=postgresql://...` from **Supabase Dashboard → Connect → Session pooler** (or run `0001`–`0004` in Supabase SQL Editor if you prefer not to store `DATABASE_URL` locally).
2. Reply **"ready"** and I will immediately run `npm run supabase:migrate` and `npm run supabase:verify` against your live project and append the live verification output here.
