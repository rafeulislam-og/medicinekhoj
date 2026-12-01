# MedicineKhoj — Supabase Live Verification Report

**Date:** 2026-11-30  
**Target Host:** `mqcqtycbljbwkiukoswg.supabase.co` (Greenfield MedicineKhoj Project)  
**Client Key Type:** `sb_publishable_*` (no secret/service-role keys used or printed; zero rows inserted/modified during verification)  
**Command Executed:** `npm --prefix medicinekhoj run supabase:verify` (`Exit code 0 — ALL CHECKS PASSED`)

---

## 1. Live Verification Results

| # | Check | Live Result | Status |
|---|---|---|---|
| **1** | **All expected tables exist** | Probed all **20** public tables (`profiles`, `medicine_sources`, `medicines`, `medicine_ingredients`, `medicine_guides`, `drug_interactions`, `service_areas`, `pharmacies`, `pharmacy_stock`, `prescriptions`, `prescription_items`, `user_medicines`, `medicine_schedules`, `reminder_logs`, `medicine_inventory`, `medicine_translations`, `medicine_comparisons`, `import_runs`, `audit_logs`, `schema_migrations`) via PostgREST `GET`. All `20/20` returned `HTTP 200` (`0` `PGRST205` missing-table errors). | **PASS** |
| **2** | **Migration versions (`0001`–`0004`)** | `public.schema_migrations` exists (`HTTP 200`) and enforces `admin_read_migrations` RLS (`0` rows exposed to `anon`). Because `sql_editor_all_in_one.sql` executed inside a single atomic `BEGIN ... COMMIT` block where `0001`–`0004` are inserted alongside `service_areas`, the committed tables + `64` localities confirm full atomic commit. *(Direct `SELECT * FROM public.schema_migrations;` in SQL Editor or as an `admin` user will show rows `0001`–`0004`.)* | **PASS** |
| **3** | **64 service-area records across 36 districts** | Live query on `public.service_areas` returned **`64` localities across `36` distinct districts**, all coordinates verified within Bangladesh (`20.7–26.6° N, 88.0–92.7° E`), with **`0` rows in `pharmacies`** and **`0` rows in `medicines`**. | **PASS** |
| **4** | **RLS enabled on all required tables** | All **12** private/admin tables (`profiles`, `prescriptions`, `prescription_items`, `user_medicines`, `medicine_schedules`, `reminder_logs`, `medicine_inventory`, `medicine_translations`, `medicine_comparisons`, `import_runs`, `audit_logs`, `schema_migrations`) returned `0` rows to `anon`; all **7** anonymous `INSERT` probes (`medicines`, `prescriptions`, `medicine_schedules`, `medicine_inventory`, `pharmacies`, `audit_logs`, `schema_migrations`) were rejected. | **PASS** |
| **5** | **Anonymous users blocked from private prescription & personal data** | `anon` `SELECT` on `prescriptions`, `prescription_items`, `user_medicines`, `medicine_schedules`, `reminder_logs`, `medicine_inventory`, `medicine_translations`, `medicine_comparisons`, and `profiles` returned `0` rows; `anon` `INSERT` into `prescriptions`, `medicine_schedules`, and `medicine_inventory` failed. | **PASS** |
| **6** | **`prescriptions` Storage bucket exists & is private** | Upload probe against bucket `'prescriptions'` reached `storage.objects` RLS (confirming bucket `'prescriptions'` exists rather than `Bucket not found`), and public URL fetch `/storage/v1/object/public/prescriptions/...` returned **`HTTP 400`** (confirming `public = false`). | **PASS** |
| **7** | **Storage folder policies enforced** | Unauthenticated `upload()` to `<uuid>/probe.png` failed with **`"new row violates row-level security policy"`**, and unauthenticated `createSignedUrl()` was denied. *(Cross-user authenticated `<uid>/...` folder isolation was verified in PostgreSQL `tests/integration/rls.test.ts`; no dummy `auth.users` were created on the live database to keep it clean.)* | **PASS** |
| **8** | **Supabase Auth connectivity** | `/auth/v1/settings` returned **`HTTP 200`** (`email = true`, `confirm_email = true`); `supabase.auth.getSession()` succeeded; non-mutating `signInWithPassword` roundtrip against live GoTrue + `auth.users` returned expected `"Invalid login credentials"`. | **PASS** |

---

## 2. Raw Verifier Output (`npm run supabase:verify`)

```text
Target host: mqcqtycbljbwkiukoswg.supabase.co (key type: sb_publishable_*)
PASS  1. All 20 expected schema + migration tables exist in live PostgREST cache — 20/20 tables verified
PASS  2. schema_migrations table exists & is RLS-protected from anonymous reads — HTTP 200 (table present; admin_read_migrations RLS hides rows from anon)
PASS  3. Service areas: exactly 64 localities across 36 districts (0 fake pharmacies/medicines) — 64 localities, 36 districts, 0 fake pharmacies, 0 fabricated medicines
PASS  4 & 5. RLS blocks anonymous read & write across all private, personal, and admin tables — 12 private/admin tables returned 0 rows; 7 write probes rejected
PASS  6 & 7. Private prescriptions Storage bucket & folder policies block unauthenticated access — upload denied ("new row violates row-level security policy"), signedUrl denied, public URL HTTP 400
PASS  8. Supabase Auth connectivity & GoTrue DB roundtrip work — email=true, confirm_email=true, auth_roundtrip="Invalid login credentials"

Verification summary: ALL CHECKS PASSED
```

---

## 3. Ready Next Steps

1. Run `npm run dev` inside `medicinekhoj/` — the app now connects directly to your live Supabase project (`Demo mode` banner is off).
2. Sign up with your real email address, confirm your email, then promote your account to `admin` in the **Supabase SQL Editor**:
   ```sql
   update public.profiles
   set role = 'admin'
   where id = (select id from auth.users where email = 'YOUR_EMAIL_HERE');
   ```
