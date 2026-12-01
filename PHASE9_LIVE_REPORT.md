# Phase 9 Live Verification Report (MediSafe + MediCompare)

- **Target Supabase Project:** `mqcqtycbljbwkiukoswg.supabase.co`
- **Verification Scope:** Live read-only schema, RLS, PostgREST, starter dataset integrity, Playwright browser E2E, TypeScript, ESLint, production Vite build, and PGlite two-user RLS integration tests after running `supabase/sql_editor_phase9_medisafe_compare.sql` (`0008_medisafe_medicompare.sql`).
- **Mutation Policy:** Zero fake clinical records, zero fake prices, and zero synthetic personal rows were inserted into the live database.

## 10-Point Verification Checklist Results

| # | Verification Requirement | Status | Observed Evidence |
| :--- | :--- | :--- | :--- |
| 1 | Migration `0008` recorded using `filename` column | **Verified (RLS-protected + PGlite-verified)** | Live query `select version,filename,applied_at from schema_migrations where version='0008'` succeeded cleanly with zero column error and returned `0` rows to anonymous API key (`admin_read_migrations` RLS policy hides rows from `anon`); exact `('0008', '0008_medisafe_medicompare.sql')` insert/read verified in `tests/integration/rls.test.ts`. |
| 2 | `drug_interactions` contains `description_bn`, `evidence_level`, `reviewed_at`, `reviewed_by` | **PASS (Live)** | `supabase:verify-safe-compare` Check 2 & `test:phase9` Check 4 queried all 4 columns live across all 3 rows (`evidence_level = 'confirmed'`, non-empty `description_bn`, `reviewed_at = null`, `reviewed_by = null`). |
| 3 | `medicines` contains `release_mechanism` | **PASS (Live)** | `supabase:verify-safe-compare` Check 3 selected `release_mechanism` cleanly alongside `id,brand_name,generic_name,price_bdt,verification` across all 16 live starter medicines. |
| 4 | `safety_checks` table exists with user ownership & RLS | **PASS (Live)** | `supabase:verify` Check 1 (`21/21` tables) & `supabase:verify-safe-compare` Check 4 verified all 7 columns (`id,user_id,title,medicine_ids,unknown_medicines,summary,created_at`) live with RLS enabled and UUID validation enforced. |
| 5 | `medicine_comparisons` contains `title` column | **PASS (Live)** | `supabase:verify-safe-compare` Check 5 & `test:phase9` Check 4 verified `select id,user_id,title,medicine_ids,created_at` against live PostgREST. |
| 6 | All tables have active RLS policies | **PASS (Live + PGlite)** | `supabase:verify` Checks 4 & 5 verified all 13 private/admin tables hide rows from `anon` and reject 9 write probes live; `tests/integration/rls.test.ts` verified `pg_tables` `rowsecurity = true` across 100% of `public` tables after `0008`. |
| 7 | Anonymous users cannot read/write private safety checks or comparisons | **PASS (Live)** | Live anonymous queries returned `0` rows on `safety_checks` and `medicine_comparisons`; anonymous `INSERT` rejected with `"permission denied for table safety_checks"` and `"permission denied for table medicine_comparisons"`; anonymous `INSERT` on `drug_interactions` also rejected. |
| 8 | User A cannot access User B's safety checks or comparison history | **Verified in PGlite RLS (Skipped live without test user credentials)** | Live check 6 skipped cleanly because no `TEST_USER_A_*` / `TEST_USER_B_*` credentials are configured in `.env.local` (no synthetic live auth users were created). Enforced and tested in `tests/integration/rls.test.ts` (tests 18 & 19) using real migrations `0001`–`0008` and isolated JWT roles (`U1` vs `U2`). |
| 9 | Existing 3 verified interaction records remain intact | **PASS (Live)** | Live DB contains exactly the 3 NLM pairs (`amlodipine|simvastatin`, `azithromycin|warfarin`, `caffeine|ciprofloxacin`) with `verified = true`, `source_id` present, `description_bn` populated, `evidence_level = 'confirmed'`, and `reviewed_at = null`. |
| 10 | MediSafe & MediCompare work against live Supabase data | **PASS (Live E2E)** | `npm run test:phase9` passed `4/4` checks against `vite preview` connected to live Supabase (`0` page errors). |

## Command Execution Summary

### 1. General Supabase Verification (`npm --prefix medicinekhoj run supabase:verify`)
- **Result:** **8/8 checks PASSED**
  - **1:** `21/21` expected tables verified in live PostgREST cache (including `safety_checks`).
  - **2:** `schema_migrations(version,filename)` HTTP `200`, `admin_read_migrations` hides rows from `anon`.
  - **3:** `64` localities across `36` districts, `0` fake pharmacies, `16` catalogue medicines.
  - **4 & 5:** `13` private/admin tables returned `0` rows to `anon`; `9` write probes rejected.
  - **6 & 7:** Private Storage bucket isolated (`upload` denied, `createSignedUrl` denied, public URL HTTP `400`).
  - **8:** Auth connectivity & GoTrue roundtrip working (`email=true`, `confirm_email=true`).

### 2. Phase 9 Live Verification (`npm --prefix medicinekhoj run supabase:verify-safe-compare`)
- **Result:** **5/5 active checks PASSED** (Check 6 skipped — no `TEST_USER_A_*` / `TEST_USER_B_*` env creds)
  - Check 1: `schema_migrations(version,filename,applied_at)` schema valid; `admin_read_migrations` hides rows from `anon`.
  - Check 2: `3/3` verified NLM `drug_interactions` intact with `description_bn`, `evidence_level='confirmed'`, `reviewed_at=null`; anon `INSERT` rejected.
  - Check 3: `medicines.release_mechanism` column live; starter coverage `16` medicines, `18` ingredients, `6` guides.
  - Check 4: `safety_checks` `7/7` columns live, `0` anon rows, anon `INSERT` rejected.
  - Check 5: `medicine_comparisons` `5/5` columns live (including `title`), `0` anon rows, anon `INSERT` rejected.

### 3. Live Browser E2E (`npm --prefix medicinekhoj run test:phase9`)
- **Result:** **4/4 checks PASSED**
  - Check 1 (MediSafe live): Duplicate `Paracetamol` (`Napa` + `Napa Extra`), external verified watch-outs (`Zimax`/warfarin & `Caffeine`/ciprofloxacin) with Bangla `description_bn` toggle verified, unlisted medicine warning, `"Absence of a database hit never establishes safety"` disclaimer, and unauthenticated History `Sign in` gate verified.
  - Check 2 (MediCompare desktop `1440x900`): All 14 rows rendered cleanly, `17` empty clinical/price cells displayed honestly as `Not available`, `"Only differences"` filter toggle, and interchangeability warning verified.
  - Check 3 (MediCompare mobile `390x844`): Stacked cards with `0` horizontal overflow and Bangla toggle verified.
  - Check 4 (Live RLS & enriched `drug_interactions`): `0` anon rows on `safety_checks` and `medicine_comparisons`, `3` enriched verified `drug_interactions` visible, `0` page errors.

### 4. Automated Build, Lint, Unit & Integration Suites
- **TypeScript (`npm --prefix medicinekhoj run typecheck`):** Passed (`0` errors).
- **ESLint (`npm --prefix medicinekhoj run lint`):** Passed (`0` errors).
- **Vitest (`npm --prefix medicinekhoj test`):** **8/8 test files, 84/84 tests PASSED** (`19/19` PGlite migration/RLS tests in `tests/integration/rls.test.ts` + `65/65` unit/UI tests across 7 files).
- **Production Build (`npm --prefix medicinekhoj run build`):** Passed (`181` modules transformed).

## Live Data Coverage

| Dataset | Live Count | Status / Provenance |
| :--- | :---: | :--- |
| Catalogue medicines (`medicines`) | **16** | `source_listed` (DGDA starter set, `release_mechanism` & `price_bdt` unpopulated unless explicitly sourced) |
| Active ingredients (`medicine_ingredients`) | **18** | Normalized ingredient mappings for all 16 starter medicines |
| Clinical monographs (`medicine_guides`) | **6** | `source_listed` (WHO EML / MedlinePlus, `reviewed_at = NULL`) |
| Drug interactions (`drug_interactions`) | **3** | Verified `source_listed` NLM pairs with English + Bangla `description_bn`, `evidence_level = 'confirmed'`, `reviewed_at = NULL` |
| Bangladesh service areas (`service_areas`) | **64** | 64 localities across 36 districts |
| Personal/fake records seeded | **0** | No synthetic pharmacies, prices, prescriptions, safety checks, or comparisons inserted |

## Remaining Limitations

1. **Authenticated Two-User Live Probe:** Because `.env.local` holds only `VITE_SUPABASE_PUBLISHABLE_KEY` and no `TEST_USER_A_*` / `TEST_USER_B_*` credentials, cross-user User A vs User B isolation on live auth sessions was skipped in `supabase:verify-safe-compare` and is covered via real-SQL PostgreSQL simulation in `tests/integration/rls.test.ts` (`19/19` passing). To run live authenticated checks, supply `TEST_USER_A_EMAIL` / `TEST_USER_A_PASSWORD` and `TEST_USER_B_EMAIL` / `TEST_USER_B_PASSWORD` in environment variables.
2. **Migration Row Inspection via Anon Key:** `schema_migrations` is protected by `admin_read_migrations` RLS, so anonymous queries confirm the `(version, filename, applied_at)` schema and zero data leakage, while reading the literal `'0008'` row requires an admin role or SQL Editor query (`select * from public.schema_migrations order by version;`).
3. **Reference Interaction Breadth:** Live `drug_interactions` currently holds 3 verified NLM pairs; `MediSafe` explicitly informs users of dataset incompleteness and never implies safety when a pair is absent.
4. **Pharmacist Review Metadata:** Starter guides and the 3 interaction pairs remain `source_listed` (`reviewed_at = NULL`) until reviewed and signed off by an authorized clinical administrator.
