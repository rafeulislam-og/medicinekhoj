# Phase 9 Completion Report: MediSafe + MediCompare

## Overview

Phase 9 upgrades **MediSafe** and **MediCompare** on top of the existing MedicineKhoj architecture without modifying completed modules (`Authentication`, `MediLens`, `MediFind`, `MediGuide`, `MediScript`, `MediReminder`, `MediExpiry`, `MediTranslate`) or loosening existing Row Level Security policies.

## Implemented Features

### Part A — MediSafe (`src/pages/MediSafe.tsx`, `src/lib/safety.ts`)
- **Live Catalogue Selection & Unlisted Entries:** Select 1 or more medicines from Supabase (`MedicinePicker`) displaying brand (EN/Bangla), generic (EN/Bangla), strength, dosage form, and active ingredients, plus optional unlisted/unknown medicine entry with explicit non-checkability warnings.
- **Duplicate Active Ingredient Detection:** Detects shared active ingredients across selected products (e.g., `Napa` + `Napa Extra` -> duplicate `Paracetamol`).
- **Source-Backed Interaction Checking:** Uses strict `verified = true` and `source_id IS NOT NULL` gating, separates `confirmed` interactions from `potential` / `incomplete` evidence, and excludes unverified/unsourced entries and similarity-based guesses.
- **Evidence & Severity Discipline:** Displays severity badges (`major`, `moderate`, `minor`, `contraindicated`) only when backed by verified row metadata; otherwise shows `Severity unverified`.
- **Bangla & English Explanations + Provenance:** Renders both English and Bangla explanations (`description` and `description_bn`), source names (`medicine_sources`), `source_ref`, and distinguishes `Source-listed · Not pharmacist-reviewed` from `Pharmacist-reviewed` (`reviewed_at`).
- **Incomplete Dataset Notice & Single-Medicine Watch-outs:** Explicitly reports pair coverage (`covered/total`) and states that absence of a listed interaction never establishes safety. Displays reference watch-outs involving external substances (e.g., `Azithromycin ↔ warfarin`, `Caffeine ↔ ciprofloxacin`) without conflating them with co-selected pairs.
- **Private Safety Check History:** Authenticated users can save, inspect, re-open, and delete private `safety_checks` records; unauthenticated users see `SignInPrompt` in the History tab. Includes `.txt` report export and EN/বাংলা toggle.

### Part B — MediCompare (`src/pages/MediCompare.tsx`, `src/lib/compare.ts`)
- **2–6 Product Comparison Across All 14 Rows:**
  1. Brand name (EN/BN)
  2. Generic name (EN/BN)
  3. Active ingredients
  4. Strength
  5. Dosage form
  6. Release mechanism (strictly derived from recorded fields/explicit formulation tags without fabrication)
  7. Manufacturer
  8. Verified price (displays `Not available` when absent; zero fake prices)
  9. Approved uses
  10. Common side effects
  11. Important warnings (`Serious adverse effects` + `Precautions`)
  12. Contraindications
  13. Source references
  14. Verification status (`Pharmacist-reviewed` vs `Source-listed (not pharmacist-reviewed)` vs `Unverified`)
- **Difference Highlighting & Filtering:** Highlights differing rows, computes summary counts (`differingCount / 14`), detects shared generic groups, and toggles between all 14 rows and differing-only rows.
- **Clinical Interchangeability Warning:** Explicitly cautions users that sharing a generic name does not make different products or release forms automatically interchangeable.
- **Responsive Desktop & Mobile Views, Export & Saved History:** Side-by-side table on desktop (`>= md`), stacked comparison cards on mobile (`< md`), Print, `.txt` export, EN/বাংলা toggle, and private `medicine_comparisons` Save / Load / Delete workflow.

### Part C — Additive Database Migration (`0008_medisafe_medicompare.sql`)
- Extends `drug_interactions` with `description_bn`, `evidence_level` (`confirmed | potential | incomplete`), `reviewed_at`, and `reviewed_by`, backfilling Bangla translations (`U&'...'` ASCII escapes) strictly onto the 3 existing verified NLM reference rows while keeping `reviewed_at = NULL`.
- Extends `medicines` with `release_mechanism`.
- Creates private per-user `public.safety_checks` with strict RLS (`own_all`: `user_id = auth.uid()`), `anon`/`authenticated` PostgREST grants, and `audit_safety_checks` audit trigger.
- Extends `medicine_comparisons` with optional `title` and `audit_medicine_comparisons` audit trigger.
- Regenerated standalone setup bundle `supabase/sql_editor_all_in_one.sql` (57,528 strict ASCII bytes across 8 migrations) and SQL Editor script `supabase/sql_editor_phase9_medisafe_compare.sql`.

## Lawful Drug Interaction Data Source Evaluation

| Source | Licensing / Access | Suitability for MedicineKhoj | Current Status |
| :--- | :--- | :--- | :--- |
| **U.S. NLM DailyMed / MedlinePlus** | Public domain (SPL / clinical summaries) | High — authoritative FDA-submitted labeling and MedlinePlus interaction monographs | Active starter source (`3` verified `source_listed` interactions; `6` clinical guides) |
| **FDA openFDA Drug Labeling API** | Public domain, rate-limited free JSON API | Suitable for curated batch ingestion of `drug_interactions` label sections | Compatible as an admin-reviewed curation pipeline |
| **NIH RxNav Drug Interaction API** | Legacy public API discontinued Jan 2, 2024 | Not viable for live runtime calls; must not depend on deprecated endpoint | Excluded |
| **WHO ATC / DDD** | Reference classification (non-commercial standards) | Good for active ingredient/class normalization; does not provide pair-wise interaction text | Reference taxonomy only |
| **DrugBank** | Commercial / restricted academic license | Cannot be scraped or bundled in open consumer apps without paid redistribution rights | Excluded |

## Live Database Coverage Summary

- **Medicines:** 16 `source_listed` products
- **Active Ingredients:** 18 `medicine_ingredients` rows
- **Clinical Guides:** 6 `source_listed` guides (`reviewed_at = NULL`)
- **Drug Interactions:** 3 verified `source_listed` NLM pairs (`amlodipine + simvastatin`, `azithromycin + warfarin`, `caffeine + ciprofloxacin`)

## Verification Results

- **TypeScript (`npm --prefix medicinekhoj run typecheck`):** Passed (0 errors).
- **ESLint (`npm --prefix medicinekhoj run lint`):** Passed (0 errors).
- **Vitest Unit & RLS Integration (`npm --prefix medicinekhoj test`):** **8/8 test files, 83/83 tests passed**:
  - `tests/unit/lib.test.ts`: 43/43 passed (including Phase 9 MediSafe & MediCompare logic tests)
  - `tests/unit/phase9-ui.test.tsx`: 3/3 passed
  - `tests/unit/mediguide-ui.test.tsx`: 4/4 passed
  - `tests/unit/auth-ui.test.tsx`: 5/5 passed
  - `tests/unit/phase6-ui.test.tsx`: 4/4 passed
  - `tests/unit/phase7-ui.test.tsx`: 3/3 passed
  - `tests/unit/phase8-ui.test.tsx`: 3/3 passed
  - `tests/integration/rls.test.ts`: 18/18 passed (including `0008_medisafe_medicompare.sql` & `sql_editor_all_in_one.sql` idempotency and User A vs User B RLS isolation)
- **Production Build (`npm --prefix medicinekhoj run build`):** Passed (181 modules transformed).
- **Live Supabase General Verification (`npm --prefix medicinekhoj run supabase:verify`):** **8/8 checks passed** (20/20 tables verified, 64 localities / 36 districts, 0 fake pharmacies, anonymous isolation across 12 private/admin tables, private storage isolation, Auth roundtrip).
- **Live Playwright Browser Verification (`npm --prefix medicinekhoj run test:phase9`):** **4/4 checks passed**:
  1. Live MediSafe (`Napa` + `Napa Extra` + `Zimax`): duplicate active ingredient `Paracetamol`, verified external watch-outs, unlisted medicine warning, incomplete-dataset disclaimer, EN/বাংলা toggle, and guest History `Sign in` gate verified.
  2. Live MediCompare Desktop (`1440x900`): all 14 rows rendered cleanly with honest `Not available` labels (17 empty clinical/price cells), `Only differences` toggle, and interchangeability caution verified.
  3. Live MediCompare Mobile (`390x844`): stacked card view with zero horizontal overflow (`scrollWidth <= innerWidth + 1`) and Bangla toggle verified.
  4. Live Supabase RLS check: verified `drug_interactions` readable (`3`), anonymous reads blocked on private comparison records, `0` page errors.

## Deployment Note & Remaining Limitations

1. **Apply Phase 9 SQL in Live Supabase:** Execute `supabase/sql_editor_phase9_medisafe_compare.sql` in the Supabase SQL Editor to activate `public.safety_checks`, `drug_interactions.description_bn` / `evidence_level` / `reviewed_at` / `reviewed_by`, `medicines.release_mechanism`, and `medicine_comparisons.title` on the hosted database. (`MediSafe` already handles missing `safety_checks` gracefully before the SQL is applied.)
2. **Interaction Coverage:** The live reference dataset currently covers 3 verified NLM interaction pairs; `MediSafe` explicitly informs users of this limitation and never claims safety when no hit is returned.
