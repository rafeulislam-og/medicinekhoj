# MedicineKhoj — Phase 3: Bangladesh Medicine Database & Search Engine Report

**Date:** 2026-12-01  
**Target Supabase Host:** `mqcqtycbljbwkiukoswg.supabase.co`

---

## 1. Official Bangladesh DGDA / DGHS Registry Research & Lawful Access

### Published Standards & Field Mapping
- **BD-Core FHIR Profile (`BDMedication`):** `https://fhir.dghs.gov.bd/core/StructureDefinition/bd-medication` (FHIR R4 `Medication`).
  - `Medication.code` bound to `https://dgda.gov.bd/fhir/ValueSet/registered-drugs` (`https://fhir.dghs.gov.bd/core/CodeSystem/dgda-drug-registry`), using slug format `{DAR-number}--{trade-name-slug}` (stored in `medicines.dgda_reg_no` + `medicines.source_ref`).
  - `Medication.form` aligned with `bd-dose-form` / EDQM Standard Terms (`medicines.dosage_form`).
  - `Medication.ingredient` mapped via OCL `Has-active-ingredient` to ICD-11 MMS substance codes (`medicine_ingredients.ingredient_name`, `normalized_name`, `strength`, `icd11_code`).
- **Official DGDA Portal (`https://dgda.gov.bd` — Allopathic Drug Database):** Publishes Trade Name, Generic Name (with DCC reference), Strength, Dosage Form, Manufacturer, DAR Registration Number, and MRP (where published), supporting interactive search and authorized CSV/Excel exports.
- **Live Server Availability (Probed 2026-12-01):** `fhir.dghs.gov.bd/core/*.json` and `tr.ocl.dghs.gov.bd` returned `HTTP 502 Bad Gateway` from upstream nginx. Per rules, **no undocumented APIs or prohibited bulk scraping were used**.

---

## 2. Schema, Ingestion Pipeline & Search Engine Implementation

1. **Additive Schema Migration ([`0005_medicine_search_and_starter.sql`](file:///i:/MedicineKhoj/medicinekhoj/supabase/migrations/0005_medicine_search_and_starter.sql) & [`sql_editor_phase3_starter.sql`](file:///i:/MedicineKhoj/medicinekhoj/supabase/sql_editor_phase3_starter.sql)):**
   - Added `brand_name_bn` and `generic_name_bn` to `public.medicines`, `icd11_code` to `public.medicine_ingredients`, and `source_ref`, `reviewed_at`, `reviewed_by` to `public.medicine_guides` (`0` breaking changes to existing Auth/RLS schema).
2. **Ingestion, Validation & Coverage Pipeline ([`csvImport.ts`](file:///i:/MedicineKhoj/medicinekhoj/src/lib/csvImport.ts), [`import-medicines.ts`](file:///i:/MedicineKhoj/medicinekhoj/scripts/import-medicines.ts)):**
   - Maps both canonical columns and official DGDA export headers (`Trade Name`, `Generic Name`, `Dosage Description`, `Company Name`, `DAR No`, `MRP`).
   - Normalizes Bangla digits/units (`৫০০ মি.গ্রা.` -> `500 mg`) and dosage forms (`Tab.` -> `Tablet`, `Cap.` -> `Capsule`), validates DAR format and prices, parses single/multi-ingredient formulations, detects duplicates within CSV and against DB, and exports **Import Error CSV** + **Data Coverage CSV**.
3. **Bilingual & Typo-Tolerant Search Engine ([`search.ts`](file:///i:/MedicineKhoj/medicinekhoj/src/lib/search.ts), [`medicines.ts`](file:///i:/MedicineKhoj/medicinekhoj/src/lib/medicines.ts), [`MediGuide.tsx`](file:///i:/MedicineKhoj/medicinekhoj/src/pages/MediGuide.tsx)):**
   - Supports **brand**, **generic**, **strength**, **manufacturer**, **multi-token combinations** (`"Paracetamol Square"`, `"Napa 500"`), **Bangla script & digits** (`"নাপা ৫০০"`, `"ওমিপ্রাজল"`, `"প্যারাসিটামল স্কয়ার"`), and **spelling variations** (`"Omeprasol"`, `"Azithromicin"`, `"Paracetamoi"`) via phonetic folding + Levenshtein similarity + prefix-stem candidate fetching.
4. **Medicine Detail & Admin Review / Coverage UI ([`MedicineDetail.tsx`](file:///i:/MedicineKhoj/medicinekhoj/src/pages/MedicineDetail.tsx), [`AdminDashboard.tsx`](file:///i:/MedicineKhoj/medicinekhoj/src/pages/AdminDashboard.tsx)):**
   - Separate clinical monograph display with explicit verification badge, cited source, `source_ref`, and `reviewed_at` date (**explicitly labelled `Not pharmacist-reviewed` whenever `reviewed_at` is `NULL` or status != `verified`**).
   - Admin **Import**, **Catalogue Review Queue** (`source_listed` / `unverified` / `verified`), and **Coverage** tabs with downloadable CSV reports.

---

## 3. Verified Starter Catalogue & Honest Data Coverage

**Starter Dataset ([`starter_catalogue_bd.csv`](file:///i:/MedicineKhoj/medicinekhoj/public/templates/starter_catalogue_bd.csv) & [`sql_editor_phase3_starter.sql`](file:///i:/MedicineKhoj/medicinekhoj/supabase/sql_editor_phase3_starter.sql)):**  
*This is a 16-medicine functional starter catalogue — **not** a nationwide catalogue.*

| Metric | Count | Share | Notes |
|---|---|---|---|
| **Total starter medicines** | `16` | `100.0%` | Real DGDA-registered Bangladesh brands (Napa, Napa Suspension, Napa Extra, Ace, Seclo, Sergel, Maxpro, Pantonix, Monas, Fexo, Alatrol, Zimax, Comet, Amdocal, Bizoran, Orsaline-N) |
| **Distinct generics / manufacturers** | `13` / `7` | — | Beximco, Square, Healthcare, Renata, Incepta, ACME, SMC |
| **Status: `source_listed`** | `16` | `100.0%` | **0% marked `verified` / pharmacist-reviewed** prior to human pharmacist sign-off |
| **Brand, Generic, Strength, Form, Manufacturer, Bangla Name, Active Ingredients** | `16` | `100.0%` | `18` normalized ingredient rows (`2` combination formulations) |
| **DGDA DAR No. & Price (BDT)** | `0` | `0.0%` | Intentionally `NULL` rather than guessed; populate from official DGDA export |
| **Clinical guides (`source_listed`)** | `6` | `37.5%` | Public-domain NLM MedlinePlus / WHO EML monographs (`reviewed_at = NULL`) |
| **Reviewed clinical guides** | `0` | `0.0%` | Requires registered pharmacist/admin review |
| **Source-backed drug interactions** | `3` | — | Cited from NLM MedlinePlus (`amlodipine+simvastatin`, `azithromycin+warfarin`, `caffeine+ciprofloxacin`) |

---

## 4. Actual Test Results

- **`npm run typecheck` & `npm run lint`:** **PASS** (`0` errors, `0` warnings)
- **`npm run build`:** **PASS** (`169` modules built in `2.83s`)
- **CLI Importer Dry-Run (`import-medicines.ts starter_catalogue_bd.csv --dry-run`):** **PASS** (`rows=16 valid=16 duplicates=0 errors=0`)
- **Unit, Auth UI & PostgreSQL RLS Suite (`npm test` — `41/41` Passed):**
  - [`lib.test.ts`](file:///i:/MedicineKhoj/medicinekhoj/tests/unit/lib.test.ts): **`23/23` PASS** — Brand, generic, strength, manufacturer, Bangla (`নাপা ৫০০`, `ওমিপ্রাজল`, `প্যারাসিটামল স্কয়ার`), typo-tolerant search (`Omeprasol`, `Azithromicin`, `Paracetamoi`), DGDA header alias mapping, Bangla strength/form normalization, invalid DAR/strength/price rejection, duplicate detection, and coverage CSV generation.
  - [`auth-ui.test.tsx`](file:///i:/MedicineKhoj/medicinekhoj/tests/unit/auth-ui.test.tsx): **`5/5` PASS**
  - [`rls.test.ts`](file:///i:/MedicineKhoj/medicinekhoj/tests/integration/rls.test.ts): **`13/13` PASS** — Verified `0001`–`0005` twice on fresh PostgreSQL (`16` `source_listed` starter medicines, `0` falsely marked `verified`, `6` unreviewed guides, RLS enforced on all public tables).
- **Live Chromium Browser & Mobile Search Suite (`npm run test:auth` — `8 Passed, 0 Failed, 1 Skipped`):**
  - Mobile search on `/app/guide` verified at **`360px` and `375px`** (`0` horizontal overflow, all search/filter/chip controls `>= 44px`).
  - *Two-user live browser test status:* `TEST_USER_A_*` and `TEST_USER_B_*` were not present in `.env.local`, so live two-user browser session isolation remained skipped (`confirm_email=true` is active on Supabase; PostgreSQL two-user RLS + Storage isolation passed in `rls.test.ts`).

---

## 5. Limitations & Remaining Tasks

1. **Apply Phase 3 delta SQL on live Supabase:** Run [`supabase/sql_editor_phase3_starter.sql`](file:///i:/MedicineKhoj/medicinekhoj/supabase/sql_editor_phase3_starter.sql) in **Supabase Dashboard → SQL Editor** (remembering not to highlight partial lines when clicking **Run**) to load the `0005` columns and 16-item starter catalogue into `mqcqtycbljbwkiukoswg.supabase.co`.
2. **Nationwide DGDA catalogue expansion:** Obtain authorized CSV/Excel exports from DGDA (`dgda.gov.bd`) to expand beyond the 16-item starter set (~35,000+ registered brands in Bangladesh) and populate verified DAR numbers and official MRPs.
3. **Pharmacist clinical review:** Have a registered Bangladeshi pharmacist review imported `source_listed` monographs before setting `reviewed_at` and `verification = 'verified'`.
4. **Optional live two-user browser run:** Add two confirmed test accounts (`TEST_USER_A_*`, `TEST_USER_B_*`) to `.env.local` to execute Check #7 in `tests/e2e/auth-live.mjs`.
