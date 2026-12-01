# MedicineKhoj — Data Coverage Report (Phase 10)

**Target Project:** `mqcqtycbljbwkiukoswg.supabase.co`  
**Audit Date:** 2026-12-01  
**Policy:** Zero invented medicines, zero fabricated clinical claims, zero guessed prices or DGDA registration numbers, and zero synthetic pharmacies.

---

## 1. Live Database Inventory

| Category | Verified Live Count | Status / Provenance |
| :--- | :---: | :--- |
| **Total Medicine Records (`medicines`)** | **16** | `source_listed` (DGDA Allopathic Registry starter set) |
| **Distinct Generics (`normalized_generic`)** | **13** | Paracetamol, Paracetamol+Caffeine, Omeprazole, Esomeprazole, Pantoprazole, Montelukast, Fexofenadine HCl, Cetirizine DiHCl, Azithromycin, Metformin HCl, Amlodipine, Amlodipine+Olmesartan, Oral Rehydration Salts |
| **Distinct Manufacturers** | **7** | Beximco Pharmaceuticals, Square Pharmaceuticals, Healthcare Pharmaceuticals, Renata PLC, Incepta Pharmaceuticals, The ACME Laboratories, SMC Enterprise |
| **Active Ingredient Rows (`medicine_ingredients`)** | **18** | Normalized active ingredient + strength mappings |
| **Clinical Guide Monographs (`medicine_guides`)** | **6** | `source_listed` (WHO EML 23rd List & U.S. NLM MedlinePlus: Napa, Seclo, Zimax, Comet, Amdocal, Orsaline-N) |
| **Pharmacist-Reviewed Medicines / Guides** | **0 / 0** | `reviewed_at` is `NULL` on all starter rows; never labeled Pharmacist-reviewed |
| **Source-Listed Medicines / Guides** | **16 / 6** | Cited to `medicine_sources` |
| **Unverified Records** | **0** | None imported yet |
| **Verified Drug Interactions (`drug_interactions`)** | **3** | Verified `source_listed` NLM pairs (`amlodipine|simvastatin`, `azithromycin|warfarin`, `caffeine|ciprofloxacin`) with Bangla `description_bn`, `evidence_level='confirmed'`, `reviewed_at=NULL` |
| **Verified MedicineKhoj Pharmacies (`pharmacies`)** | **0** | No synthetic pharmacies; real pharmacies register via `PharmacyDashboard` and await admin approval |
| **Available Pharmacy Stock Rows (`pharmacy_stock`)** | **0** | Populated only by approved pharmacy owners |
| **Community Pharmacy Discovery** | Live Overpass | Fetched client-side on demand from OpenStreetMap Overpass API (`MediFind` explicitly separates OSM community listings from MedicineKhoj-verified pharmacies) |
| **Geographic Service Areas (`service_areas`)** | **64 localities / 36 districts** | Verified Bangladesh coordinates (`lat` 20.7–26.6, `lng` 88.0–92.7) |

---

## 2. Missing Data Disclosed Honestly

1. **Catalogue Scale:** Only 16 starter Bangladesh medicines are seeded. Broadening beyond 16 requires importing authorized DGDA exports or manufacturer-verified CSV datasets via **Admin -> Import** (`public/templates/medicines_template.csv`) or CLI (`scripts/import-medicines.ts` requiring `SUPABASE_SECRET_KEY`).
2. **DGDA DAR Numbers & Unit Prices (`dgda_reg_no`, `price_bdt`):** Currently `NULL` for starter rows (`0 / 16`) because verified indicative MRP / official DAR strings were not bulk-redistributed without a signed DGDA export licence. `MediGuide` and `MediCompare` honestly display `"Not available"` / `"Not recorded"`.
3. **Remaining Clinical Guides:** `10 / 16` starter medicines do not yet have `medicine_guides` rows (`Sergel`, `Maxpro`, `Pantonix`, `Monas`, `Fexo`, `Alatrol`, `Ace`, `Napa Extra`, `Napa Suspension`, `Bizoran`).
4. **DGHS Official Source Probe (`npm run check:sources`, 2026-12-01):**
   - `https://fhir.dghs.gov.bd/` -> HTTP `200` (`text/html` FHIR Implementation Guide docs; `/metadata` returns HTTP `404`).
   - `https://tr.ocl.dghs.gov.bd/` -> HTTP `200` (`text/html`).
   - **Conclusion:** Live bulk JSON/FHIR auto-sync from DGHS is **NOT APPLICABLE / Blocked** until DGDA/DGHS publishes a public API endpoint with explicit redistribution permission; authorized CSV import remains the canonical ingestion pipeline.

---

## 3. Continuous Expansion Pipeline Ready

- **Admin UI Batch Importer (`src/pages/AdminDashboard.tsx`):** Validated CSV preview, dedupe key checks (`normalized_brand + strength + dosage_form + manufacturer`), explicit source binding (`medicine_sources`), coverage percentage breakdown (`CoverageTab`), and clinical review queue (`ClinicalReviewTab`).
- **CLI Batch Importer (`scripts/import-medicines.ts`):** Requires `SUPABASE_SECRET_KEY` (server-side only).
- **Geographic Template (`public/templates/service_areas_64_bd.csv`):** Validated 64 localities expandable via CSV without claiming pharmacy stock coverage.
