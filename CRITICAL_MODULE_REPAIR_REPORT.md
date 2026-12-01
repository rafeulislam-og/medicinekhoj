# MEDICINEKHOJ — CRITICAL MODULE REPAIR REPORT

**Project:** MedicineKhoj (*Find Medicines. Understand Medicines. Manage Medicines.*)  
**Developer & Product Owner:** RAFEUL  
**Live Supabase Target:** `mqcqtycbljbwkiukoswg.supabase.co`  
**Date:** 2026-12-01  

---

## 1. Root Cause of Each Reported Problem

### Priority 1 — MediGuide (`"Clinical monograph not yet recorded"`)
- **Database linkage mismatch:** Live `public.medicine_guides` uses a 1:1 unique foreign key `medicine_id -> public.medicines(id)` without a generic-level fallback key (`normalized_generic` / `generic_id`).
- **Missing database coverage:** Out of **16 live starter medicines** across **13 distinct generic formulations**, only **6 rows** existed in `public.medicine_guides` (`Napa 500 mg Tablet`, `Seclo 20 mg Capsule`, `Zimax 500 mg Tablet`, `Comet 500 mg Tablet`, `Amdocal 5 mg Tablet`, `Orsaline-N 20.5 g Oral Powder`). The remaining **10 medicines** (`Ace 500 mg`, `Napa 120 mg/5 ml Suspension`, `Napa Extra`, `Sergel`, `Maxpro`, `Pantonix`, `Monas`, `Fexo`, `Alatrol`, `Bizoran`) had no `medicine_guides` rows.
- **No sibling generic inheritance:** `MedicineDetail.tsx`, `MediGuide.tsx`, and `MediCompare.tsx` queried `medicine_guides` strictly by exact `medicine_id`, preventing same-generic brands such as **Ace (Paracetamol)** and **Napa 120 mg/5 ml Suspension (Paracetamol)** from referencing the live `Paracetamol` monograph.
- **Combined pregnancy/breastfeeding display:** `pregnancy_info` rendered as a single combined block rather than separate `Pregnancy information` and `Breastfeeding information` sections.

### Priority 2 — MediSafe (Checker Perceived to Do Nothing)
- **Single-medicine ambiguity:** Selecting 1 medicine showed no prominent guidance banner or primary CTA explaining that pairwise checking requires at least 2 medicines (only a brief footnote below disclaimers).
- **Selection friction:** `MedicinePicker.tsx` hid options completely until `>= 2` characters were typed.
- **Starter pair mismatch against live DB interactions:** Live `drug_interactions` only contained **3 pairs** (`amlodipine + simvastatin`, `azithromycin + warfarin`, `caffeine + ciprofloxacin`). None of those pairs have both co-ingredients inside the 16 starter medicines (`simvastatin`, `warfarin`, and `ciprofloxacin` are not seeded medicines), so choosing any 2 starter medicines yielded 0 direct pair hits without a clear check summary strip, same-class therapeutic overlap warnings (e.g., dual PPI or dual antihistamine selection), or exact unlisted-substance pair matching.

### Priority 3 — MediLens (~34% OCR Confidence & Failed Catalogue Match)
- **Noisy single-pass bilingual OCR:** `MediLens.tsx` ran a single `eng+ben` Tesseract pass under default `PSM 3` (prose page layout) on global-autocontrasted grayscale. Colored English medicine carton logos (like `Napa`) triggered false Bengali character ligatures that degraded accuracy and crashed confidence.
- **Short brand names dropped before matching:** `candidatesFromText()` sorted OCR tokens descending by character length and kept only the longest 12 tokens — discarding short brands like `Napa` (4 chars), `Ace` (3 chars), and `Fexo` (4 chars) whenever long leaflet/manufacturer words were present.
- **Excessive penalty on 1-char OCR slips:** `matchMedicines()` applied a `0.78` strict cutoff plus `* 0.45` penalty, crushing short brands on minor OCR substitutions (e.g., `N4pa`, `Secl0`, `Alatr0l`).
- **Missing explicit workflow actions:** Dedicated `Reprocess`, `Edit Extracted Text`, `Search Catalogue`, `View Match`, and fine tilt straightening controls were missing or merged ambiguously.

### Priority 4 — MediFind (Zero Results & Overpass Timeouts)
- **Browser CORS blocker on `overpass.openstreetmap.fr`:** Live Chromium diagnostics (`net::ERR_FAILED`) confirmed `overpass.openstreetmap.fr` omits `Access-Control-Allow-Origin` headers, failing in real browsers despite returning `200 OK` in Node.js.
- **Overpass timeout & slow query shape:** Primary `overpass-api.de` returned `HTTP 502` / `HTTP 406` under load, `lz4`/`kumi`/`private.coffee` timed out or rate-limited (`HTTP 429`), and the wide `5 km` 4-clause query on Dhaka exhausted backend CPU.
- **Manual-only trigger & missing geocoding:** Choosing an `Area` cleared previous listings and required a separate button click instead of auto-discovering, and users could not type free-text addresses (`"Mirpur 10, Dhaka"`).

---

## 2. Files Changed

| Area | File | Purpose |
| --- | --- | --- |
| MediGuide | `src/lib/clinicalReference.ts` | Authoritative NLM MedlinePlus + WHO EML source-listed monographs (`verification = 'source_listed'`, `reviewed_at = null`) for all 13 starter generics. |
| MediGuide | `src/lib/guide.ts` | Added `DETAIL_CLINICAL_SECTIONS`, `parsePregnancyBreastfeedingBlock()`, and `resolveClinicalGuide()` (direct DB -> live generic DB inheritance -> source-listed NLM/WHO generic reference). |
| MediGuide UI | `src/pages/MedicineDetail.tsx`, `src/pages/MediGuide.tsx`, `src/pages/MediCompare.tsx`, `src/lib/i18n.tsx` | Resolved generic monographs on detail/list/compare views, separated Pregnancy vs. Breastfeeding sections, added drug-interaction jump links, and preserved `Not yet pharmacist-reviewed` provenance. |
| MediSafe | `src/components/MedicinePicker.tsx`, `src/lib/safety.ts`, `src/pages/MediSafe.tsx` | Added browse-on-focus & `excludeIds`, `findTherapeuticOverlaps()` (PPI/antihistamine class overlap), exact `findUnlistedIngredientHits()`, 1-medicine warning CTA, summary strip, and EN/BN display. |
| MediLens | `src/lib/imagePrep.ts`, `src/lib/ocr.ts`, `src/lib/parse.ts`, `src/lib/medicines.ts`, `src/pages/MediLens.tsx` | Preserved high-res inputs up to 2400 px, added tilt straighten + `applyUnsharpMask()` + `applyAdaptiveThreshold()`, multi-pass `runPackageOcr()` (`color-sparse`, `enhanced-block`, `adaptive-binary`, `bangla`), `repairOcrConfusables()`, `expandOcrAliases()`, fixed short-brand retrieval in `candidatesFromText()`, low-OCR confidence capping, and added all 8 explicit controls. |
| MediFind | `src/lib/overpass.ts`, `src/lib/geocode.ts`, `src/pages/MediFind.tsx` | CORS-safe Overpass mirror failover (`maps.mail.ru`, `overpass-api.de`, `lz4`, `kumi`), exponential backoff, `OverpassError` kinds, 40 m proximity deduplication, Nominatim rate-limited & cached geocoder + bounded pharmacy fallback, free-text address UI, 3 separate discovery modes, auto-discovery, and distinct loading/empty/timeout/error states. |
| SQL & Tests | `supabase/migrations/0010_clinical_guides_and_interactions.sql`, `supabase/sql_editor_phase11_clinical_repair.sql`, `tests/unit/lib.test.ts`, `tests/integration/rls.test.ts`, `tests/e2e/critical-repair-live.mjs` | Strictly ASCII idempotent clinical & interaction expansion SQL (`reviewed_at = NULL`, `filename` column in `schema_migrations`), unit tests, PGlite RLS tests, and Playwright live verification suite. |

---

## 3. Database Changes & Manual SQL Status

- **Prepared & verified in PGlite (100% 7-bit ASCII, idempotent, preserves RLS):**
  - [0010_clinical_guides_and_interactions.sql](file:///i:/MedicineKhoj/medicinekhoj/supabase/migrations/0010_clinical_guides_and_interactions.sql)
  - [sql_editor_phase11_clinical_repair.sql](file:///i:/MedicineKhoj/medicinekhoj/supabase/sql_editor_phase11_clinical_repair.sql)
- **Important:** Because `DATABASE_URL` and `SUPABASE_SECRET_KEY` are intentionally excluded from local credentials, migration `0010` has **not yet been executed against live Supabase** (`mqcqtycbljbwkiukoswg`).
  - Frontend MediGuide repair works **immediately right now** even prior to running `0010` via live generic inheritance (`Ace`/`Napa Suspension` -> `Paracetamol` live DB row) + source-listed NLM/WHO generic fallback (`clinicalReference.ts`).
  - Running `supabase/sql_editor_phase11_clinical_repair.sql` in Supabase SQL Editor will persist all **16/16 `medicine_guides` rows** (`source_listed`, `reviewed_at = NULL`, never overwriting pharmacist-reviewed records), add **6 verified NLM/FDA DailyMed interaction pairs** (`clopidogrel + omeprazole`, `clopidogrel + esomeprazole`, `esomeprazole + omeprazole`, `ketoconazole + omeprazole`, `esomeprazole + ketoconazole`, `cetirizine dihydrochloride + fexofenadine hydrochloride`) with Bangla descriptions (preserving the existing 3 pairs), and record `('0010', '0010_clinical_guides_and_interactions.sql')` in `public.schema_migrations`.

---

## 4. API Connectivity Findings

- **Supabase (`mqcqtycbljbwkiukoswg.supabase.co`):** Healthy (`21/21` tables, 64 service areas across 36 districts, 16 catalogue medicines, 6 DB guides, 3 DB interactions, 0 fake pharmacies, Auth & Storage RLS active).
- **OpenStreetMap Overpass Mirrors (Browser CORS & Latency Observations):**
  - `https://maps.mail.ru/osm/tools/overpass/api/interpreter` — `Access-Control-Allow-Origin: *`, `HTTP 200`, ~2–7 s for compact `node`+`way` `amenity=pharmacy` queries (can return `504` on burst `5 km` or `nwr` relation scans).
  - `https://overpass.openstreetmap.fr/api/interpreter` — returns `HTTP 200` in Node (`2.1 s`) but **fails browser CORS (`net::ERR_FAILED`, missing `ACAO`)**; excluded from default browser mirror order.
  - `https://overpass-api.de/api/interpreter` — observed `HTTP 502` / `406` without standard headers; retained strictly as backup mirror.
  - `https://lz4.overpass-api.de/api/interpreter` & `https://overpass.kumi.systems/api/interpreter` — intermittent timeout / `429`; retained as fast-timeout fallbacks (`6000 ms`).
- **OpenStreetMap Nominatim (`nominatim.openstreetmap.org`):**
  - `Access-Control-Allow-Origin: *`, `HTTP 200` in `< 700 ms` for both free-text geocoding (`Mirpur 10, Dhaka`) and `[amenity=pharmacy]` bounded box queries (`Dadu Pharmacy`, `Shuvra Pharmacy`, `Sagar Pharmacy` in Mirpur; strict 1.1 s interval + 24 h cache + seeded `service_areas` fallback).
- **Google Maps Directions:** Verified generated URLs (`https://www.google.com/maps/dir/?api=1&destination=lat,lng`).

---

## 5. Real Data Coverage

| Entity | Live DB Now | Effective App Coverage Now | After Running `0010` SQL |
| --- | --- | --- | --- |
| Catalogue medicines (`medicines`) | **16 / 16** (`source_listed`) | **16 / 16** | **16 / 16** |
| Clinical monographs (`medicine_guides`) | **6 / 16** | **16 / 16** (13/13 generics via live DB generic inheritance + NLM/WHO reference) | **16 / 16** rows persisted in DB (`reviewed_at = NULL`) |
| Verified interactions (`drug_interactions`) | **3 pairs** (`amlodipine+simvastatin`, `azithromycin+warfarin`, `caffeine+ciprofloxacin`) | **3 DB pairs + unlisted exact matching + 2 evidence-based class overlaps (PPI & 2nd-gen antihistamine)** | **9 DB pairs** + EN/BN explanations + therapeutic overlap alerts |
| Registered MedicineKhoj pharmacies | **0** (greenfield honest) | **0 verified + real OpenStreetMap community listings** (Mirpur: 40, Dhanmondi: 25, Mirpur 10: 80, GPS Banani: 33 observed) | **0** until real pharmacies onboard & approve |
| Pharmacist-reviewed sign-offs (`reviewed_at IS NOT NULL`) | **0 / 16** | **0 / 16** (strictly labeled `Source-listed · Not yet pharmacist-reviewed`) | **0 / 16** until Owner Admin clinical sign-off |

---

## 6. Before-and-After Test Results

### Checks Executed After Final Code Edits
| Check | Scope | Result |
| --- | --- | --- |
| `npm run typecheck` (`tsc --noEmit`) | Entire TypeScript codebase | **PASS (0 errors)** |
| `npm run lint` (`eslint .`) | Entire repository | **PASS (0 errors, 0 warnings)** |
| `npm run build` (`vite build`) | Production bundle (`184 modules`) | **PASS (`1.44 s`)** |
| `npm run test` (`vitest run`) | **9 files / 95 tests** (incl. 21 PGlite schema + RLS tests covering `0010`) | **PASS (95 / 95)** |
| `npm run supabase:verify` | Live Supabase tables, RLS, Storage, Auth | **PASS (8 / 8)** |
| `npm run supabase:verify-safe-compare` | Live `0008` MediSafe/MediCompare schema & anon RLS | **PASS (5 / 5 active, 1 skipped no `TEST_USER_*` creds)** |
| `node tests/e2e/critical-repair-live.mjs` | Live browser suite across MediGuide, MediSafe, MediLens (real Tesseract.js OCR), MediFind (real Overpass/Nominatim/GPS + failover/empty/timeout mocks), cross-module flows, and `360/390/768/1440` viewports | **PASS (6 / 6, 0 failed, 0 page errors)** |
| `npm run test:phase9` | MediSafe + MediCompare live E2E regression | **PASS (4 / 4)** |
| `npm run test:phase10` | Brand, 9 modules, 9 viewports (`360px`–`1440px`), protected routes | **PASS (4 / 4)** |

---

## 7. Remaining Limitations

1. **Catalogue & interaction dataset breadth:** Current starter catalogue contains 16 medicines (13 generics) and 3 live DB interaction rows (9 after executing `0010`). Full national coverage requires bulk DGDA CSV import + sourced clinical monographs via the Admin dashboard.
2. **Pharmacist review sign-off:** All clinical summaries remain honestly marked `Source-listed · Not yet pharmacist-reviewed` until an authenticated Admin/Pharmacist reviews and signs off records (`reviewed_at`, `reviewed_by`).
3. **MediFind public Overpass throttling:** Public community Overpass servers occasionally throttle rapid burst requests from a single client IP (`504`/`429`). `MediFind` mitigates this with fast mirror failover, 30-minute caching, and a 1-click Nominatim bounded backup, though a dedicated self-hosted or commercial Overpass/geocoding proxy would give higher SLA under heavy concurrent traffic.
4. **Live camera/curved foil OCR limits:** While multi-pass high-resolution OCR (color-sparse, enhanced grayscale, adaptive threshold, Bangla pass + confusable repair) reliably matches clean/rotated/slightly noisy labels (`Napa`, `Seclo`, `Alatrol`), severe motion blur or specular glare over brand typography still intentionally downgrades confidence and requires manual confirmation — by design for patient safety.

---

## 8. Features Requiring External Credentials or Owner Actions

1. **Manual SQL Editor Execution (Optional but Recommended for DB Persistence):** Paste and execute [sql_editor_phase11_clinical_repair.sql](file:///i:/MedicineKhoj/medicinekhoj/supabase/sql_editor_phase11_clinical_repair.sql) in the Supabase SQL Editor to persist all 16/16 clinical monographs and 9 verified interactions on `mqcqtycbljbwkiukoswg`.
2. **Owner Admin Account Promotion (`AdminDashboard`):** Needed to sign off pharmacist-reviewed clinical entries, import larger DGDA catalogues, and approve onboarded pharmacies.
3. **Authenticated Browser E2E Credentials (`TEST_USER_A_*`, `TEST_USER_B_*`, `TEST_PHARMACY_*`, `TEST_ADMIN_*`):** Required in `.env.local` if running live authenticated multi-user RLS tests (anonymous RLS and PGlite multi-user RLS already pass 100%).
4. **Vercel Project & Custom SMTP Setup:** Pending owner execution when ready for public launch (already documented in `FINAL_PRODUCTION_SETUP_GUIDE.md`).

---
*DEVELOPED BY RAFEUL*
