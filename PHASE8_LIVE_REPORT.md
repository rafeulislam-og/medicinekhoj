# Phase 8 Live Verification Report — MediTranslate (`0007` Executed)

**Project:** MedicineKhoj (`i:\MedicineKhoj\medicinekhoj`) — *Find Medicines. Understand Medicines. Manage Medicines.* (Developed by Rafeul)  
**Target Supabase Project:** `https://mqcqtycbljbwkiukoswg.supabase.co`  
**Date:** 2026-12-01  

---

## 1. Executive Summary

Following execution of Phase 8 migration `0007` (`sql_editor_phase8_meditranslate.sql`) in the live MedicineKhoj Supabase project (`mqcqtycbljbwkiukoswg.supabase.co`), live Supabase backend checks, live MediTranslate schema/storage verification, real-migration PostgreSQL RLS isolation tests, unit/UI workflow tests, and live Chromium E2E tests all passed cleanly without inserting any fake translation records.

---

## 2. Requested Live Verification Results

| # | Requirement | Status | Observed Evidence |
|---:|---|---|---|
| — | `npm run supabase:verify` | **PASS (8/8)** | All `20/20` schema tables verified; `schema_migrations` hidden from anon; `64` localities across `36` districts (`0` public pharmacies, `16` catalogue medicines); `12` private/admin tables return `0` anon rows & `7` write probes rejected; `prescriptions` bucket private (`HTTP 400` public endpoint); Auth GoTrue roundtrip healthy. |
| 1 | Migration `0007` is recorded | **VERIFIED LIVE SCHEMA + RLS** | Live `supabase:verify-translate` Check 1 confirmed all `18/18` columns from `0001` + `0007` (`document_title`, `document_path`, `document_mime`, `page_count`, `extraction_method`, `ocr_confidence`, `sections_json`, `engine_version`, `review_status`, `updated_at`) are active in live PostgREST. `schema_migrations` hides rows from `sb_publishable_*` via `admin_read_migrations` RLS (returning `0` rows without error), while real PGlite execution of `sql_editor_all_in_one.sql` ([rls.test.ts](file:///i:/MedicineKhoj/medicinekhoj/tests/integration/rls.test.ts)) confirms versions `0001`–`0007`. |
| 2 | `leaflet_documents` bucket exists and is private | **PASS** | `supabase:verify-translate` Check 2 confirmed `leaflet_documents` exists (no `Bucket not found`), rejects anonymous uploads (`"new row violates row-level security policy"`), exposes `0` objects on `list`, denies `createSignedUrl`, and returns `HTTP 400` on `/storage/v1/object/public/leaflet_documents/...`. |
| 3 | User-specific document access works | **PASS** | Protected `/app/translate/:id` redirects unauthenticated users to `/auth` (`test:phase8` #3); [TranslationDetail.tsx](file:///i:/MedicineKhoj/medicinekhoj/src/pages/TranslationDetail.tsx) & [MediTranslate.tsx](file:///i:/MedicineKhoj/medicinekhoj/src/pages/MediTranslate.tsx) guard private file URLs with `isValidUserStoragePath` and `signedLeafletDocumentUrl` (`120s`); exact-SQL `0007` RLS (`rls.test.ts` #17) enforces owner-only folder policies (`leaflet_select_own`, `leaflet_insert_own`, `leaflet_delete_own`) and `medicine_translations_doc_owner` constraint. |
| 4 | Anonymous uploads and reads are rejected | **PASS** | Live `medicine_translations` `SELECT` returned `0` rows and `INSERT` was rejected (`"permission denied for table medicine_translations"`); live `leaflet_documents` rejected anon upload, `list`, and `createSignedUrl`; live `test:phase8` #3 re-verified anon RLS denial from Playwright. |
| 5 | Translation records are stored correctly | **PASS** | Live schema queries across `review_status = 'machine_draft'`, `page_count >= 1`, `engine`, and `engine_version` succeeded, and PostgreSQL rejected invalid `page_count` syntax (`invalid input syntax for type integer: "notanumber"`). Full `db.insert('medicine_translations', ...)` payload with `sections_json`, `engine`, `engine_version`, and `review_status: 'machine_draft'` verified in [phase8-ui.test.tsx](file:///i:/MedicineKhoj/medicinekhoj/tests/unit/phase8-ui.test.tsx) (`59/59` unit/UI tests passed). |
| 6 | Original extracted text is preserved | **PASS** | `MediTranslate` keeps original extracted text immutable in `originalExtracted` (read-only panel in `OCR Review`) alongside editable working draft and submits `source_text: originalExtracted \|\| workingText`; live OCR extraction verified in `test:phase8` #1 (`1806–4869 ms`) and [phase8-ui.test.tsx](file:///i:/MedicineKhoj/medicinekhoj/tests/unit/phase8-ui.test.tsx). |
| 7 | Machine-generated translations are clearly labelled | **PASS** | UI permanently renders `Machine-generated · Not pharmacist-reviewed` warning notices in [MediTranslate.tsx](file:///i:/MedicineKhoj/medicinekhoj/src/pages/MediTranslate.tsx) and [TranslationDetail.tsx](file:///i:/MedicineKhoj/medicinekhoj/src/pages/TranslationDetail.tsx), downloads include the machine-translation disclaimer header, `review_status` is constrained strictly to `machine_draft | user_reviewed | needs_pharmacist_review` (verified in DB check constraint), and [phase8-ui.test.tsx](file:///i:/MedicineKhoj/medicinekhoj/tests/unit/phase8-ui.test.tsx) asserts the badge renders with output. |
| 8 | User A cannot access User B's translation documents | **VERIFIED IN RLS SUITE / SKIPPED LIVE (NO TEST CREDS)** | Real-migration PostgreSQL RLS suite ([rls.test.ts](file:///i:/MedicineKhoj/medicinekhoj/tests/integration/rls.test.ts) #17, `17/17` passed) proved User B sees `0` rows from User A's `medicine_translations`, cannot alter `review_status` or delete rows, cannot link `${U2}/...` files under `${U1}`, and cannot insert/list `${U1}/...` inside `leaflet_documents`. Live authenticated Check 5 reported `SKIP` because zero fake test accounts or translation records were inserted into production Supabase. |

---

## 3. Command Execution Summary

| Command | Result | Observed Details |
|---|---|---|
| `npm --prefix medicinekhoj run supabase:verify` | **PASS (`8/8`)** | Live `mqcqtycbljbwkiukoswg.supabase.co` core tables, 64 service areas, 16 starter medicines, RLS & Auth |
| `npm --prefix medicinekhoj run supabase:verify-translate` | **PASS (`4/4` live, Check 5 `SKIP`)** | Live `18/18` `medicine_translations` columns, private `leaflet_documents` bucket (`HTTP 400`), anon deny, schema type validation |
| `npm --prefix medicinekhoj run test:integration` | **PASS (`17/17`)** | Exact migration SQL (`0001`–`0007`) + User A vs. User B RLS & private bucket isolation |
| `npm --prefix medicinekhoj run test:unit` | **PASS (`59/59`)** | All `6` unit & UI suites covering MediTranslate, MediExpiry, MediScript, MediReminder, MediGuide, Auth |
| `npm --prefix medicinekhoj run test:phase8` | **PASS (`5/5`)** | Live Chromium OCR (English leaflet, blurry, blank, spoofed), `/app/translate/:id` redirect, live RLS anon block, `360–1440px` responsive check |
| `npm --prefix medicinekhoj run typecheck` | **PASS (`0` errors)** | Full TypeScript check including [verify-phase8-live.ts](file:///i:/MedicineKhoj/medicinekhoj/scripts/verify-phase8-live.ts) |
| `npm --prefix medicinekhoj run lint` | **PASS (`0` errors, `0` warnings)** | Full ESLint check |

---

## 4. Remaining Limitations

1. **Authenticated Two-User Live Check Pending Real Test Accounts:** Live `mqcqtycbljbwkiukoswg.supabase.co` enforces `confirm_email = true` and contains zero fake translation rows, so `supabase:verify-translate` Check 5 skipped live two-user sign-in; run with `TEST_USER_A_EMAIL`/`TEST_USER_A_PASSWORD` and `TEST_USER_B_EMAIL`/`TEST_USER_B_PASSWORD` once two confirmed non-prod test users exist.
2. **External Translation Engine Default (`MyMemory`):** Without configuring a self-hosted **BUET BanglaT5** or **LibreTranslate** container in `.env.local` (`VITE_TRANSLATE_PROVIDER`), live translations still use MyMemory's ~`5,000` chars/day external endpoint rather than a dedicated clinical NMT server.
3. **Clinical Review Responsibility:** Machine translations (`review_status = 'machine_draft'`) are never equivalent to pharmacist review; Bangla/English medical safety still depends on user comparison against the original leaflet and consultation with a licensed pharmacist or physician.
