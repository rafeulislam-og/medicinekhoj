# MedicineKhoj — Phase 3 Live Database Verification Report

**Date:** 2026-12-01  
**Target Supabase Host:** `mqcqtycbljbwkiukoswg.supabase.co` (`sb_publishable_*` client key, zero rows inserted/modified during verification)  
**Commands Executed:**
- `npm --prefix medicinekhoj run supabase:verify-medicines` -> **Exit code `0` (`ALL 8 LIVE CHECKS PASSED`)**
- `npm --prefix medicinekhoj run test:auth` -> **Exit code `0` (`8` passed, `0` failed, `1` skipped; `30` live Supabase HTTPS calls)**

---

## 1. Live Database Verification Results (`1`–`8`)

| # | Check | Live Query Result on `mqcqtycbljbwkiukoswg.supabase.co` | Status |
|---|---|---|---|
| **1 & 2** | **Medicine & related record counts** | **`16`** rows in `public.medicines`, **`18`** rows in `public.medicine_ingredients`, **`6`** rows in `public.medicine_guides`, **`2`** rows in `public.medicine_sources`, and **`3`** rows in `public.drug_interactions`. | **PASS** |
| **3** | **Brand, generic, strength & manufacturer integrity** | All **`16/16`** live rows contain non-empty English + Bangla `brand_name` / `brand_name_bn`, English + Bangla `generic_name` / `generic_name_bn`, `strength`, `dosage_form`, and `manufacturer` (`13` distinct generics across `7` Bangladesh manufacturers: Beximco, Square, Healthcare, Renata, Incepta, ACME, SMC). | **PASS** |
| **4** | **Source references & verification statuses** | All **`16/16`** medicines link to `DGDA Allopathic Registered Drug Database (Bangladesh)` with `source_ref = 'DGDA Allopathic Registry'` and `verification = 'source_listed'`. All **`6/6`** clinical guides link to `WHO Model List of Essential Medicines & MedlinePlus (U.S. NLM)` with monograph `source_ref` and `verification = 'source_listed'`. | **PASS** |
| **5** | **Zero false pharmacist-reviewed claims or fabricated fields** | `verification = 'verified'` count = **`0`** on both `medicines` and `medicine_guides`; `verified_at` / `verified_by` non-null = **`0`**; `reviewed_at` / `reviewed_by` non-null = **`0`**; unverified DAR / price guesses (`dgda_reg_no`, `price_bdt`) = **`0`**. Live detail page renders **`Not pharmacist-reviewed`** and **`DAR No. not recorded`**. | **PASS** |
| **6** | **RLS policies on all 6 medicine-related tables** | Public `SELECT` works on `medicines`, `medicine_ingredients`, `medicine_guides`, `medicine_sources`, and `drug_interactions`, while `import_runs` returns **`0` rows** to `anon`. Anonymous `INSERT` probes on all **6/6** tables were rejected by RLS, and anonymous `UPDATE` (`set verification = 'verified'`) + `DELETE` probes left all `16` starter rows intact. | **PASS** |
| **7** | **Live search by brand, generic, spelling variation & Bangla** | Verified both via PostgREST query script and live Chromium browser (`/app/guide`):<br>• Brand `'Seclo'` -> `Seclo 20 mg Capsule`<br>• Generic `'Paracetamol'` -> `4` hits (`Ace`, `Napa 500 mg`, `Napa 120 mg/5 ml`, `Napa Extra`)<br>• Bangla brand `'নাপা'` -> `Napa` family<br>• Bangla generic `'ওমিপ্রাজল'` -> `Seclo` (`বাংলা match` badge)<br>• Bangla generic + manufacturer `'প্যারাসিটামল স্কয়ার'` -> `Ace` (`Square Pharmaceuticals PLC`)<br>• Spelling variation `'Azithromicin'` -> `Zimax` (`Closest spelling match` badge) | **PASS** |
| **8** | **Admin Catalogue Review Queue access** | Live PostgREST Review Queue query (`verification = 'source_listed'`, ordered by `brand_name` ascending) returned all **`16` records (`Ace` -> `Zimax`)**; `/app/admin` UI route remains guarded by `<ProtectedRoute roles={['admin']}>` (`CatalogueTab` loads this exact queue for authorized `admin` accounts). | **PASS** |

---

## 2. Live Catalogue Inventory Verified on `mqcqtycbljbwkiukoswg.supabase.co`

1. **Ace** (`এইস`) · Paracetamol · `500 mg` · Tablet · Square Pharmaceuticals PLC · `source_listed`
2. **Alatrol** (`অ্যালাট্রল`) · Cetirizine Dihydrochloride · `10 mg` · Tablet · Square Pharmaceuticals PLC · `source_listed`
3. **Amdocal** (`অ্যামডোক্যাল`) · Amlodipine · `5 mg` · Tablet · Beximco Pharmaceuticals Ltd. · `source_listed`
4. **Bizoran** (`বিজোরান`) · Amlodipine + Olmesartan Medoxomil · `5 mg + 20 mg` · Tablet · Beximco Pharmaceuticals Ltd. · `source_listed`
5. **Comet** (`কমেট`) · Metformin Hydrochloride · `500 mg` · Tablet · Square Pharmaceuticals PLC · `source_listed`
6. **Fexo** (`ফেক্সো`) · Fexofenadine Hydrochloride · `120 mg` · Tablet · Square Pharmaceuticals PLC · `source_listed`
7. **Maxpro** (`ম্যাক্সপ্রো`) · Esomeprazole · `20 mg` · Tablet · Renata PLC · `source_listed`
8. **Monas** (`মোনাস`) · Montelukast · `10 mg` · Tablet · The ACME Laboratories Ltd. · `source_listed`
9. **Napa** (`নাপা`) · Paracetamol · `500 mg` · Tablet · Beximco Pharmaceuticals Ltd. · `source_listed`
10. **Napa** (`নাপা`) · Paracetamol · `120 mg/5 ml` · Suspension · Beximco Pharmaceuticals Ltd. · `source_listed`
11. **Napa Extra** (`নাপা এক্সট্রা`) · Paracetamol + Caffeine · `500 mg + 65 mg` · Tablet · Beximco Pharmaceuticals Ltd. · `source_listed`
12. **Orsaline-N** (`ওরস্যালাইন-এন`) · Oral Rehydration Salts · `20.5 g` · Oral Powder · SMC Enterprise Ltd. · `source_listed`
13. **Pantonix** (`প্যান্টোনিক্স`) · Pantoprazole · `20 mg` · Tablet · Incepta Pharmaceuticals Ltd. · `source_listed`
14. **Seclo** (`সেকলো`) · Omeprazole · `20 mg` · Capsule · Square Pharmaceuticals PLC · `source_listed`
15. **Sergel** (`সার্জেল`) · Esomeprazole · `20 mg` · Capsule · Healthcare Pharmaceuticals Ltd. · `source_listed`
16. **Zimax** (`জিম্যাক্স`) · Azithromycin · `500 mg` · Tablet · Square Pharmaceuticals PLC · `source_listed`
