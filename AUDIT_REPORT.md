# MedicineKhoj — Greenfield Implementation Audit Report

**Audit Date:** 2026-11-30  
**Project Path:** `i:\MedicineKhoj\medicinekhoj`  
**Build & Test Verification Executed During Audit:**
- `npm run typecheck` (`tsc --noEmit`): **0 errors**
- `npm run lint` (`eslint .`): **0 errors, 0 warnings**
- `npm test` (Vitest unit + PGlite PostgreSQL RLS): **29/29 passed** (`18` unit + `11` SQL/RLS integration)
- `npm run build` (`tsc --noEmit && vite build`): **Succeeded** (`168` modules transformed, `2.48s`)
- `npm run test:e2e` (Playwright Chromium against production `dist/`): **21/21 passed**

---

## 1. Working and Verified

### Architecture, Build & Code Quality (Checks 1, 14)
- **Clean greenfield structure:** Isolated in `medicinekhoj/` (`src/components`, `src/lib`, `src/pages`, `supabase/migrations`, `scripts`, `public/templates`, `tests/{unit,integration,e2e}`), React 19 + TypeScript + Vite 8 + Tailwind CSS 3, route-level lazy splitting (`MapView`, `pdfjs-dist`, and all module pages split into separate chunks).
- **Zero TypeScript, ESLint, or build errors:** Verified live (`0` TS errors, `0` lint warnings/errors, `0` uncaught runtime page errors across 19 routes).
- **Medical safety boundaries:** Symptom Guide, disease diagnosis, temporary medicine recommendations, and automatic dosage generation are completely absent from codebase and schema.

### Database Schema, Migrations & RLS (Checks 3, 13)
- **All 17 required core tables + 2 support tables (`medicine_guides`, `import_runs`):** Normalized PostgreSQL DDL in `supabase/migrations/0001_schema.sql` with foreign keys, indexes, `updated_at` triggers, and DB-level `CHECK` constraints (`verified` requires `source_id`; ordered `ingredient_a < ingredient_b`; `prescriptions.file_path` restricted to `<user_id>/...`; `quantity >= 0`; `cardinality(medicine_ids) between 2 and 6`).
- **Row-Level Security (`0002_rls.sql`):** Verified against embedded PostgreSQL (`PGlite`) in `tests/integration/rls.test.ts` (`11/11` passed):
  - Self-signup cannot escalate to `admin` (`handle_new_user()` restricts to `user` or `pharmacy`).
  - `protect_role()` trigger blocks non-admin role updates and logs legitimate admin role changes.
  - Strict owner isolation on `prescriptions`, `prescription_items`, `user_medicines`, `medicine_schedules`, `reminder_logs`, `medicine_inventory`, `medicine_translations`, and `medicine_comparisons`.
  - Unapproved pharmacies hidden from `anon`/public; pharmacy owners blocked from self-approving (`approved = true`); `pharmacy_stock` writable only by pharmacy owner or `admin`.
  - `audit_logs` populated only by `SECURITY DEFINER` triggers (no client `INSERT` policy; `SELECT` restricted to `admin`).
- **64 Localities / 36 Districts Seed (`0004_service_areas.sql` & `serviceAreasSeed.ts`):** Verified by both SQL integration and Playwright tests (`64` unique `(district, locality)` pairs across `36` Bangladesh districts, all within `20.7–26.6° N, 88.0–92.7° E`, with `0` fake pharmacies and `0` fabricated medicines).

### Nine Product Modules — Local/Demo & Algorithmic Verification (Checks 2, 6–11)
- **A. MediLens (`MediLens.tsx`, `ocr.ts`, `parse.ts`):** Verified end-to-end in Chromium with real `tesseract.js` (`eng`) reading a generated medicine label PNG (`Fakecillin / Sampleine 250 mg`), extracting strength, matching catalogue with `high` confidence, editable OCR draft, manual fallback search, and verification badge.
- **B. MediFind (`MediFind.tsx`, `MapView.tsx`, `geo.ts`):** Verified end-to-end: medicine filter, 36-district & 64-locality filter, browser geolocation + Haversine distance (`km`) + radius filter, Leaflet + OpenStreetMap container, stock status/price/date display, and Google Maps directions URL (`https://www.google.com/maps/dir/?api=1&destination=23.79,90.41`).
- **C. MediGuide (`MediGuide.tsx`, `MedicineDetail.tsx`):** Verified search, brand/generic/strength/form/manufacturer/price display, active ingredients, clinical guide sections (`uses`, `mechanism`, `benefits`, `side_effects`, `warnings`, `contraindications`, `pregnancy_info`, `storage`), provisional warning when unverified, verified interactions, and cited sources.
- **D. MediScript (`MediScript.tsx`, `files.ts`):** Verified magic-byte file sniffing (spoofed `.pdf` with `MZ` header rejected in browser test), editable OCR draft, doctor/date/items entry, and private history creation/deletion in local mode.
- **E. MediReminder (`MediReminder.tsx`, `schedule.ts`):** Verified user-confirmed daily/weekly schedules, overdue `pending` → `missed` (>120 min), marking `Taken`/`Skipped`, pause/resume, and refill due/soon badges.
- **F. MediExpiry (`MediExpiry.tsx`, `schedule.ts`):** Verified personal inventory, batch/unit/quantity `+/-` updates, `expired` and `<=30d` `expiring` banners.
- **G. MediTranslate (`MediTranslate.tsx`, `translate.ts`):** Verified sentence-aware chunking (`<=450` chars), side-by-side English/Bangla view, machine-translation caution, and saved history (MyMemory endpoint also probed live via HTTP `200`).
- **H. MediSafe (`MediSafe.tsx`, `safety.ts`):** Verified multi-medicine duplicate active ingredient detection, source-backed `verified` interaction alerts (unverified/unsourced rows strictly ignored), checked-pair coverage counter, and pharmacist disclaimer.
- **I. MediCompare (`MediCompare.tsx`):** Verified 2–6 medicine side-by-side table, difference highlighting, verified vs. unverified price labelling, precaution rows, and same-generic non-interchangeability notice.
- **Admin Medicine CSV Import (`AdminDashboard.tsx`, `csvImport.ts`):** Verified in unit + E2E tests: required columns, strength/price validation, brand/generic normalization, duplicate detection, batch import, `import_runs` logging, and CSV error report generation.

### Responsiveness & Accessibility (Check 12)
- **8-viewport sweep (`tests/e2e/smoke.mjs`):** Verified **zero horizontal overflow** (`scrollWidth <= clientWidth`) across `360px`, `375px`, `390px`, `430px`, `768px`, `1024px`, `1280px`, and `1440px` on all `19` public/app routes (`152/152` checks passed), mobile drawer navigation at `360px`/`375px`, and `>= 44px` touch targets on primary interactive controls.

---

## 2. Implemented but Not Tested

1. **Live Supabase PostgREST, Auth & Session Flows (`src/lib/supabase.ts`, `src/lib/db.ts` lines 49–96, `src/lib/auth.tsx` lines 36–56):**
   - Because `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are not configured in this workspace, all browser E2E tests exercised the `localStorage` demo adapter rather than live PostgREST queries, email confirmation (`CHECK_EMAIL`), or JWT refresh.
2. **Supabase Private Storage Bucket & Policies (`0003_storage.sql`, `src/lib/storage.ts`):**
   - `uploadPrivate()`, 120-second `signedUrl()`, `removeFile()`, and `storage.objects` folder RLS policies (`(storage.foldername(name))[1] = auth.uid()::text`) cannot run in PGlite or demo mode (`uploadPrivate` returns `null` when `supabase` is null) and require two-user testing on a hosted Supabase project.
3. **Multi-Page PDF Rendering + OCR (`src/lib/ocr.ts` `pdfToImages` via `pdfjs-dist`):**
   - `pdfToImages()` is bundled and wired into `MediScript` and `MediTranslate`, but automated tests only exercised PNG image OCR and spoofed-PDF rejection — no real valid `.pdf` file has been run through `pdfjs-dist` + `tesseract.js` in an automated test.
4. **Bangla (`ben` / `eng+ben`) Tesseract Traineddata Accuracy (`MediLens`, `MediScript`):**
   - Playwright E2E tested `eng` OCR; `ben` and `eng+ben` language options are wired in the UI but were not exercised in automated tests against real Bangla medicine packaging.
5. **CLI Medicine Import Script (`scripts/import-medicines.ts`) & Official Source Probe (`scripts/check-official-sources.ts`):**
   - Type-checked and linted, and `csvImport.ts` is unit-tested, but `scripts/import-medicines.ts` has not been executed end-to-end against a live Supabase project (nor in `--dry-run` mode inside the test suite).
6. **CSV Import UIs for Pharmacy Stock, Bulk Pharmacies & Service Areas (`PharmacyDashboard.tsx` `importStock`, `AdminDashboard.tsx` `importPharmacies` & `importAreas`):**
   - Implemented in UI with templates in `public/templates/`, but not covered by automated Playwright or unit tests.
7. **Browser Camera Stream (`capture="environment"`), Real OS Notifications & PWA Service Worker (`public/sw.js`):**
   - `sw.js` registers only in `import.meta.env.PROD` and notifications fire while the tab/PWA is open; real mobile camera capture, notification permission prompts, and PWA installability have not been manually tested on physical Android/iOS devices.

---

## 3. Missing or Broken

### Code & Script Defects / Feature Gaps
1. **Broken `ON CONFLICT` in CLI importer when `url` is `NULL` (`scripts/import-medicines.ts` line 45):**
   - `sb.from('medicine_sources').upsert({ name: sourceName }, { onConflict: 'name,url' })` passes `url` as `NULL`. Because `0001_schema.sql` defines `unique (name, url)` without `NULLS NOT DISTINCT`, PostgreSQL treats `NULL` values as distinct — re-running the CLI script with the same `--source` name inserts duplicate `medicine_sources` rows instead of reusing the existing source.
2. **Environment variable drift (`.env.example` vs. `Static.tsx`):**
   - `Contact` page (`src/pages/Static.tsx` line 25) and docs read `VITE_CONTACT_EMAIL`, which is missing from `.env.example`. Also `.env.example` line 9 references `scripts/import-medicines.mjs` instead of `scripts/import-medicines.ts`.
3. **Saved comparisons cannot be viewed (`src/pages/MediCompare.tsx`):**
   - Users can click **Save comparison** to insert into `medicine_comparisons`, but no UI exists anywhere to list, reload, or delete saved comparisons.
4. **Incomplete Bangla (`bn`) UI translation (`src/lib/i18n.tsx`):**
   - Only ~55 key strings are in the `BN` dictionary. Module subtitles, empty-state copy, form hints, admin/pharmacy labels, and legal/static pages (`Static.tsx`) remain English-only when switched to `বাংলা`.
5. **Missing Auth password-reset & user profile edit flows (`src/pages/Auth.tsx`, `profiles` table):**
   - No "Forgot password" (`resetPasswordForEmail` / update password) flow, and no UI for users to edit `profiles.full_name`, `profiles.phone`, or persist `profiles.language`.
6. **Pharmacy management gaps (`PharmacyDashboard.tsx`, `AdminDashboard.tsx`):**
   - Pharmacy owners cannot edit a submitted pharmacy's details (name, phone, address, coordinates) or delete their pharmacy from `PharmacyDashboard.tsx`.
   - Admin CSV pharmacy import (`AdminDashboard.tsx` line 211) assigns `owner_id: user.id` (the admin) with no UI to reassign ownership to a pharmacy owner account.
7. **Client-side full-table fetches will bottleneck at scale (`MediFind.tsx`, `AdminDashboard.tsx`):**
   - `MediFind.tsx` fetches all approved `pharmacies` via `db.all(...)` into browser memory; `AdminDashboard.tsx` `ImportTab` fetches all `medicines` via `db.all(...)` to check duplicate keys in the browser (slow once catalogue reaches ~20k–35k Bangladesh brand entries).
8. **No closed-app Web Push notifications & no CSP header:**
   - Reminders only notify while a tab/PWA window is open (no VAPID Web Push + scheduled Edge Function). `vercel.json` sets `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`, but lacks a `Content-Security-Policy` header.

### External Data & Infrastructure Blockers
9. **No live Supabase project or Vercel deployment connected yet:** App currently runs in local `localStorage` demo mode (unsuitable for production).
10. **Official Bangladesh medicine data sources currently unreachable / unlicensed:** Live probes of `https://fhir.dghs.gov.bd/metadata` and `https://tr.ocl.dghs.gov.bd/` returned HTTP `502 Bad Gateway`; the production catalogue, clinical guides, and drug interactions are intentionally empty pending authorized DGDA/DGHS data.

---

## 4. Prioritized Remaining Blockers

| Priority | Blocker | Type | Required Action |
|---|---|---|---|
| **P0 — Critical (Launch Blocker)** | Live Supabase project & Storage/RLS verification | Infrastructure | Provision a **new** Supabase project, apply `0001`–`0004` migrations, configure `.env.local` + Vercel env vars, and test Auth + private `prescriptions` bucket signed URLs across two real accounts. |
| **P0 — Critical (Launch Blocker)** | Authorized Bangladesh medicine & interaction dataset | Data / Legal | Obtain redistribution confirmation or authorized CSV export from DGDA/DGHS; import with source citations and pharmacist review for clinical guides/interactions. |
| **P1 — High (Code Bug)** | `scripts/import-medicines.ts` duplicate `medicine_sources` on `NULL` URL + `.env.example` drift | Engineering | Fix source lookup/unique index (`NULLS NOT DISTINCT` or select-then-insert by `name`) and add `VITE_CONTACT_EMAIL` + `.ts` path in `.env.example`; add `--dry-run` + PDF OCR automated tests. |
| **P1 — High (Security / Legal)** | CSP header, Auth rate-limiting/CAPTCHA, and legal review | Security / Legal | Add `Content-Security-Policy` to `vercel.json`, enable Supabase Auth CAPTCHA/email confirmation, and have a Bangladeshi lawyer review Privacy, Terms, and Medical Disclaimer. |
| **P2 — Medium (Product Completeness)** | Password reset, saved comparisons list, pharmacy edit/owner assignment, full Bangla copy | Product UX | Add password-reset flow, saved comparisons history in `MediCompare`, pharmacy detail editing/ownership assignment, and complete Bangla string coverage. |
| **P3 — Scale / Post-MVP** | Server-side filtering for large catalogues & Web Push | Scalability | Move `MediFind` spatial/area filtering and `ImportTab` dedupe checks to Postgres RPC/queries for 30k+ medicines; add VAPID Web Push if closed-browser reminders are required. |
