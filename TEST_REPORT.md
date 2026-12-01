# MedicineKhoj — Automated Test & Verification Report

**Date:** 2026-11-30  
**Environment:** Windows · Node.js v26.13.1 · Vite 8.4.0 · Vitest 5.1.2 · PGlite · Playwright (Chromium)

---

## 1. Static Analysis & Production Build

| Check | Command | Result |
|---|---|---|
| TypeScript strict check | `npm run typecheck` (`tsc --noEmit`) | **PASS** (0 errors) |
| ESLint | `npm run lint` (`eslint .`) | **PASS** (0 errors, 0 warnings) |
| Production bundle | `npm run build` | **PASS** (168 modules transformed, route-level lazy chunks built into `dist/`) |

---

## 2. Unit Tests (`tests/unit/lib.test.ts` — 18/18 Passed)

| Suite | Verified Behaviour | Result |
|---|---|---|
| `parse` (4 tests) | Brand/generic normalization, dosage noise stripping, Bangla digit conversion (`৫০০` → `500`), strength extraction & validation, typo-tolerant OCR catalogue matching & confidence scoring, non-match rejection | **PASS** |
| `csv import` (4 tests) | Valid row parsing, invalid strength/price/missing field error line numbers, intra-file & DB-key duplicate detection, semicolon/`+` ingredient splitting, UTF-8 BOM & quoted CSV handling, error CSV export | **PASS** |
| `safety` (2 tests) | Duplicate active ingredient detection across distinct medicines; strict filter ensuring **only** `verified: true` interactions with a non-null `source_id` are ever reported; ingredient-pair coverage calculation | **PASS** |
| `schedule & expiry` (3 tests) | Daily/weekly day-of-week & date-range occurrence calculation, >120 min overdue pending → `missed` transition, refill status (`none`/`soon`/`due`), expiry status (`expired`/`expiring`/`ok`) | **PASS** |
| `translate` (2 tests) | Sentence-aware chunking ≤ 450 chars for MyMemory limits; multi-chunk response assembly & quota/HTTP error surfacing | **PASS** |
| `file validation` (1 test) | Magic-byte sniffing (JPEG, PNG, WebP, PDF), rejection of spoofed `.exe`-as-`.png`, >10 MB rejection, PDF-disallowed guard | **PASS** |
| `service areas & geo` (2 tests) | 64 unique localities across 36 Bangladesh districts within `20.7–26.6° N, 88.0–92.7° E`; Haversine distance & Google Maps directions URL generation | **PASS** |

---

## 3. PostgreSQL Schema & RLS Integration Tests (`tests/integration/rls.test.ts` — 11/11 Passed)

Executed against real PostgreSQL (PGlite) running the exact SQL migrations (`0001_schema.sql`, `0002_rls.sql`, `0004_service_areas.sql`) with simulated Supabase JWT claims (`anon`, `authenticated`, `auth.uid()`):

1. **Profile trigger & role safety:** Self-signup creates `user` or `pharmacy` profiles only; `role: "admin"` metadata on signup is ignored (`admin` requires manual SQL). — **PASS**
2. **Service area seed integrity:** `0004_service_areas.sql` seeds 64 localities across 36 districts with valid Bangladesh coordinates and **0** fake pharmacies or medicines. — **PASS**
3. **Privilege escalation block:** Non-admin `UPDATE profiles SET role='admin'` raises an exception via `protect_role()`. — **PASS**
4. **Profile isolation:** Regular users read only their own profile; admins read all. — **PASS**
5. **Prescription RLS isolation:** User 2 and `anon` see 0 rows of User 1's prescriptions, cannot insert on User 1's behalf, and cannot update/delete User 1's rows. — **PASS**
6. **Storage path constraint:** `prescriptions.file_path` outside `<user_id>/...` is rejected by DB `CHECK`. — **PASS**
7. **Audit log immutability:** Sensitive writes populate `audit_logs` via `SECURITY DEFINER` triggers; regular users cannot read or forge audit rows. — **PASS**
8. **Reference data permissions:** `medicines` / `medicine_sources` are publicly readable (`anon`) and writable by `admin` only. — **PASS**
9. **Source-required verification:** Marking a medicine `verified` without `source_id` fails DB constraint `verified_needs_source`. — **PASS**
10. **Interaction constraints:** `drug_interactions` requires a non-null `source_id` and lexicographically ordered `(ingredient_a < ingredient_b)`. — **PASS**
11. **Pharmacy workflow RLS:** Unapproved pharmacies are hidden from `anon`/other users; owners cannot self-approve (`approved = true` blocked); stock is editable only by the owning pharmacy or admin. — **PASS**

---

## 4. Browser End-to-End & Responsive Suite (`tests/e2e/smoke.mjs` — 21/21 Passed)

Executed in headless Chromium against the production `vite preview` build (`dist/`) using synthetic test-only fixtures:

- Landing page, Bangla/English live toggle (`বাংলা` ↔ `EN`), and **Developed by Rafeul** footer credit — **PASS**
- Authentication: password length validation, sign-up, sign-out, sign-in — **PASS**
- Role authorization guard on `/app/admin` for non-admin users — **PASS**
- Service areas: 64 localities across 36 districts verified in Admin, 0 fake pharmacies — **PASS**
- Admin CSV medicine import with valid/error row counts — **PASS**
- Admin catalogue verification with source requirement — **PASS**
- Admin sourced drug interaction creation — **PASS**
- **MediGuide:** search + medicine detail page with verification badge, source citation, and interactions — **PASS**
- **MediSafe:** duplicate active ingredient warning + verified interaction alert + coverage notice — **PASS**
- **MediCompare:** side-by-side comparison table & precautions — **PASS**
- **MediExpiry:** expired and expiring-soon inventory alerts — **PASS**
- **MediReminder:** user-confirmed schedule creation & marking dose `Taken` — **PASS**
- **MediScript:** spoofed PDF rejection (magic-byte check) & private prescription history — **PASS**
- **MediTranslate:** English-to-Bangla side-by-side comparison, disclaimer & history — **PASS**
- **Pharmacy + MediFind:** owner registration → hidden while pending → admin approval → Dhaka/Dhanmondi filtering, geolocation distance (`km`), Leaflet map container, and Google Maps directions URL — **PASS**
- **MediLens OCR:** real Tesseract.js worker reads a canvas-generated medicine label PNG and matches catalogue entry with `high` confidence — **PASS**
- **Responsive layout sweep:** **0 horizontal overflow** across all **8 required widths** (`360px`, `375px`, `390px`, `430px`, `768px`, `1024px`, `1280px`, `1440px`) × **19 routes** (152 checks) — **PASS**
- **Mobile navigation:** drawer menu opens and navigates at `360px` and `375px` — **PASS**
- **Touch usability:** primary controls meet `>= 44px` height on `375px` mobile viewport — **PASS**
- **Runtime stability:** 0 uncaught page errors across the entire run — **PASS**

---

## 5. External Integrations & Honest Pre-Launch Caveats

- **Live MyMemory translation API:** Probed directly (`GET https://api.mymemory.translated.net/get?q=Take%20with%20water&langpair=en|bn` → HTTP `200`, `"পানির সঙ্গে খান"`).
- **Official DGHS FHIR (`fhir.dghs.gov.bd`) & OCL (`tr.ocl.dghs.gov.bd`):** Probed live; `/core/index.html` serves static IG documentation while `/metadata` and OCL endpoints returned HTTP `502 Bad Gateway`. Documented in `DATA_SOURCES.md`; no endpoints or medicine records were fabricated.
- **Hosted Supabase & Vercel:** Because live Supabase credentials are not configured in this workspace, E2E browser tests ran against the local demo adapter (`localStorage`), while SQL migrations and RLS policies were verified against embedded PostgreSQL (`PGlite`). Before public launch, run the live two-account Supabase Auth + Storage (`0003_storage.sql`) checks in `LAUNCH_CHECKLIST.md`.
