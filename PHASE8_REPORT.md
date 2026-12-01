# Phase 8 Verification Report — MediTranslate (Medicine Leaflet Translator)

**Project:** MedicineKhoj (`i:\MedicineKhoj\medicinekhoj`) — *Find Medicines. Understand Medicines. Manage Medicines.* (Developed by Rafeul)  
**Target Supabase Project:** `https://mqcqtycbljbwkiukoswg.supabase.co`  
**Date:** 2026-12-01  

---

## 1. Executive Summary

Phase 8 completes **MediTranslate**: an upload, OCR/PDF extraction, structured clinical section review, configurable EN <-> বাংলা translation workspace, terminology glossary, private source document storage (`leaflet_documents`), and translation provenance history (`medicine_translations`).

All automated gates (`typecheck`, `lint`, **`76/76`** Vitest unit/UI/RLS tests across `7` files, `vite build`), **`8/8`** live Supabase checks (`supabase:verify`), and **`5/5`** live Chromium + RLS checks (`test:phase8`) passed cleanly after the final edit.

---

## 2. Open-Source English <-> Bangla Translation Engine Evaluation

| Option | Bangla Quality | Medical Accuracy | Model / Disk Size | RAM Requirement | Self-Hosted / Local Feasibility | Cost / Usage Limit |
|---|---|---|---|---|---|---|
| **BUET CSE BanglaT5 (`csebuetnlp/banglat5_nmt_en_bn` + `bn_en`)** *(Recommended Self-Hosted)* | **High** (trained specifically on clean English–Bangla corpora by BUET) | **Moderate-High** (preserves syntax better than generic phrase tables, but still requires clinical review) | ~`990 MB` per direction (~`2 GB` total) | ~`2–3 GB` RAM (CPU FastAPI works; ~0.5–1.5s/paragraph) | **Yes** — Python/FastAPI container behind `VITE_TRANSLATE_PROVIDER=self_hosted` | Free (Apache-2.0 / academic weights, zero per-char quota) |
| **Meta NLLB-200-distilled-600M (`facebook/nllb-200-distilled-600M`)** | **High** (`eng_Latn` <-> `ben_Beng`) | **Moderate** (strong multilingual coverage, occasional calques on rare pharmacology) | ~`2.4 GB` (`int8` CTranslate2 ~`650 MB`) | ~`1.5–4 GB` RAM (excellent via `ctranslate2`) | **Yes** — Docker FastAPI / CTranslate2 microservice | Free (CC-BY-NC 4.0 weights; verify commercial terms) |
| **LibreTranslate (Argos Translate `en` <-> `bn`)** | **Moderate** | **Low-Moderate** (noticeably weaker on long complex leaflet sentences than BanglaT5/NLLB) | ~`250–400 MB` language pack | ~`1.5–2 GB` RAM | **Yes** — official Docker container (`VITE_TRANSLATE_PROVIDER=libretranslate`) | Free, MIT/AGPL self-hosted |
| **Helsinki-NLP OPUS-MT (`opus-mt-en-bn` / `bn-en`)** | **Low-Moderate** (smaller older MarianMT model) | **Low** (frequent literal phrasing & omitted negations if unverified) | ~`300 MB` | ~`1 GB` RAM | **Yes** — HuggingFace/ONNX | Free (CC-BY 4.0) |
| **MyMemory Free External API** *(Current Zero-Infra Default)* | **Moderate** (crowdsourced TM + MT) | **Low-Moderate** (inconsistent clinical phrasing; external network call) | `0 MB` local | `0` local RAM | Hosted API only (not local) | Anonymous ~`5,000` chars/day; rate/quota limited |

**Architectural Decision Implemented ([translate.ts](file:///i:/MedicineKhoj/medicinekhoj/src/lib/translate.ts)):**
- Built `resolveTranslationProvider()` and `translateWithProvider()` supporting **`self_hosted`** (BUET BanglaT5 / NLLB-200 microservice), **`libretranslate`** (`POST /translate`), **`mymemory`**, and **`none`** (unavailable state — throws `TranslationUnavailableError` with zero fabricated text).
- Browser-in-WASM 600M–2.4GB Transformers weights were intentionally NOT bundled into client JS so mobile devices on 4G/low RAM do not crash or download gigabytes; instead, switching `VITE_TRANSLATE_PROVIDER` cleanly upgrades to self-hosted **BUET BanglaT5** or **NLLB-200 (`int8`)** without changing UI code.

---

## 3. Capabilities Implemented

- **Document Upload & PDF Extraction** ([leaflet.ts](file:///i:/MedicineKhoj/medicinekhoj/src/lib/leaflet.ts), [MediTranslate.tsx](file:///i:/MedicineKhoj/medicinekhoj/src/pages/MediTranslate.tsx)):
  - Camera capture (`capture="environment"`), JPG/PNG/WebP/PDF upload (`10 MB` magic-byte check via `validateFile`), rotation (`±90°`), `0–40%` crop sliders, autocontrast preprocessing, and Laplacian blur scoring (`preparePackageImage`).
  - `extractLeafletFromPdf`: Multi-page `pdfjs-dist` extraction reading native text per page and automatically rendering low-text pages (`<25` non-whitespace chars) to PNG canvas for **Tesseract.js OCR fallback** (`eng`, `eng+ben`, `ben`).
- **OCR Review & Safety Preservation** ([leaflet.ts](file:///i:/MedicineKhoj/medicinekhoj/src/lib/leaflet.ts)):
  - Detects script (`English`, `বাংলা`, `Mixed EN/BN`) via `detectTextLanguage`.
  - Preserves read-only original extracted text alongside editable working text.
  - Segments text across **Product name**, **Active ingredients**, **General uses**, **Instructions**, **Warnings**, **Side effects**, **Contraindications**, **Storage instructions**, **Manufacturer information**, and **Additional leaflet text** (never silently drops paragraphs), flagging low-clarity/low-confidence (`<60%`) or symbol-noisy sections as `Uncertain OCR`.
- **Translation Workspace, Clinical Audit & History** ([MediTranslate.tsx](file:///i:/MedicineKhoj/medicinekhoj/src/pages/MediTranslate.tsx), [TranslationDetail.tsx](file:///i:/MedicineKhoj/medicinekhoj/src/pages/TranslationDetail.tsx)):
  - Section-by-section side-by-side (`Original` | `Translation`) & full-document views, `auditTranslationIntegrity` (flags dropped numbers/strengths or dropped prohibition cues such as `do not`/`avoid`/`never`), EN + বাংলা medical terminology explanations (`detectMedicalTerms`), Copy, Download (`.txt` with disclaimers), bilingual `English` / `বাংলা` UI toggle, and private history (`/app/translate/:id`) with `review_status` (`machine_draft`, `user_reviewed`, `needs_pharmacist_review` — **never** labeled pharmacist-reviewed).
- **Private Storage & Database Provenance** ([0007_meditranslate_documents.sql](file:///i:/MedicineKhoj/medicinekhoj/supabase/migrations/0007_meditranslate_documents.sql), [storage.ts](file:///i:/MedicineKhoj/medicinekhoj/src/lib/storage.ts)):
  - Extends `public.medicine_translations` with `document_title`, `document_path` (`medicine_translations_doc_owner` owner-folder constraint), `document_mime`, `page_count`, `extraction_method`, `ocr_confidence`, `sections_json`, `engine_version`, `review_status`, and `updated_at`, plus `touch_updated_at()` and `audit_row()` triggers.
  - Creates private Storage bucket `leaflet_documents` (`public = false`, `10 MB`, `JPEG`/`PNG`/`WebP`/`PDF`) with owner-only RLS policies (`leaflet_select_own`, `leaflet_insert_own`, `leaflet_delete_own`), signed URL preview/download (`120s`), and wrapped standalone script [sql_editor_phase8_meditranslate.sql](file:///i:/MedicineKhoj/medicinekhoj/supabase/sql_editor_phase8_meditranslate.sql).

---

## 4. Actual Verification Results (All 12 Required Scenarios Covered)

| Scenario | How Verified | Observed Result |
|---|---|---|
| **English leaflet** | `test:phase8` #1 (Chromium live Tesseract.js OCR) + `lib.test.ts` | Extracted Product name, Active ingredients, General uses, Instructions, Warnings, Side effects, Contraindications, Storage instructions, and Manufacturer cleanly |
| **Bangla leaflet** | `lib.test.ts` + `phase8-ui.test.tsx` | `detectTextLanguage` detected `bn`, preselected `bn -> en`, segmented বাংলা headings (`সতর্কতা`, etc.) |
| **Mixed English/Bangla content** | `lib.test.ts` + `phase8-ui.test.tsx` | `detectTextLanguage` showed `Detected script: Mixed EN/BN` and translated both sections while running `auditTranslationIntegrity` |
| **Multi-page PDF** | `phase8-ui.test.tsx` (`extractLeafletFromPdf`) | Displayed `PDF extracted (2 pages · method: mixed)` with native vs OCR page breakdown |
| **Scanned PDF (OCR fallback)** | `phase8-ui.test.tsx` (`pdf-ocr` page + low-confidence flag) | Scanned page routed to OCR fallback, flagged `Uncertain`, preserved text |
| **Blurry image** | `test:phase8` #2 (Chromium 16px Gaussian blur PNG) + `phase8-ui.test.tsx` | Laplacian check flagged `Low clarity` warning banner |
| **Unsupported file** | `test:phase8` #2 + `phase8-ui.test.tsx` | Spoofed EXE-as-JPG/PDF rejected via magic-byte header with `Unsupported file` |
| **Empty OCR result** | `test:phase8` #2 (Chromium blank PNG) + `phase8-ui.test.tsx` | Displayed explicit `no readable text` message; stayed on Upload screen without inventing text |
| **Translation provider unavailable** | `lib.test.ts` + `phase8-ui.test.tsx` (`providerOverride: none`) | Threw `TranslationUnavailableError`; UI rendered `Translation provider unavailable` with zero fabricated translation |
| **Translation history** | `phase8-ui.test.tsx` + `App.tsx` + `TranslationDetail.tsx` | Saved provenance (`engine`, `engine_version`, `review_status: 'machine_draft'`, `sections_json`) and verified `/app/translate/:id` auth guard in `test:phase8` #3 |
| **User A vs User B isolation** | `rls.test.ts` #17 (exact SQL in PGlite) + live `test:phase8` #3 | User B and anon saw `0` rows in `medicine_translations`, could not write cross-user `document_path`, and `leaflet_documents` enforced `10 MB` private owner-folder RLS |
| **Mobile & desktop responsiveness** | `test:phase8` #4 (`360×844`, `390×844`, `768×844`, `1440×844`) | Zero horizontal overflow (`scrollWidth <= clientWidth + 1`), `0` controls `<44 px`, `0` uncaught `pageerror` exceptions |

### Command Summary
| Command | Result | Observed Details |
|---|---|---|
| `npm --prefix medicinekhoj run supabase:bundle` | **PASS** | `53,044` ASCII bytes combining migrations `0001`–`0007` |
| `npm --prefix medicinekhoj run typecheck` | **PASS** | `0` TypeScript errors |
| `npm --prefix medicinekhoj run lint` | **PASS** | `0` ESLint errors, `0` warnings |
| `npm --prefix medicinekhoj test` | **PASS** | **`7/7` files, `76/76` tests** (`lib.test.ts`: 40, `phase8-ui.test.tsx`: 3, `rls.test.ts`: 17, `phase7-ui.test.tsx`: 3, `phase6-ui.test.tsx`: 4, `mediguide-ui.test.tsx`: 4, `auth-ui.test.tsx`: 5) |
| `npm --prefix medicinekhoj run build` | **PASS** | `tsc --noEmit && vite build`: `180` modules built in `1.45s` |
| `npm --prefix medicinekhoj run supabase:verify` | **PASS** (`8/8`) | All core live Supabase checks healthy |
| `npm --prefix medicinekhoj run test:phase8` | **PASS** (`5/5`) | Live Chromium OCR (EN leaflet, blur, blank, spoof), `/app/translate/:id` auth redirect, live `medicine_translations` anon RLS deny, `360–1440px` responsiveness |

---

## 5. Required Live Database Migration

Because `.env.local` intentionally uses only `sb_publishable_*` (no `DATABASE_URL` or secret key stored locally), apply Phase 8 migration `0007` once on `mqcqtycbljbwkiukoswg`:
- Paste and execute [sql_editor_phase8_meditranslate.sql](file:///i:/MedicineKhoj/medicinekhoj/supabase/sql_editor_phase8_meditranslate.sql) in the Supabase SQL Editor (creates the new `medicine_translations` provenance columns, triggers, private `leaflet_documents` bucket, and `0007` entry in `schema_migrations`).

---

## 6. Honest Limitations & Remaining Blockers

1. **Hosted Default Free Tier Limits:** Out of the box without running a local Python translation container, `VITE_TRANSLATE_PROVIDER` defaults to MyMemory's public anonymous API (~5,000 chars/day, sends text externally, inconsistent clinical Bangla quality). Setting `VITE_TRANSLATE_PROVIDER=self_hosted` with a deployed **BUET BanglaT5** or **NLLB-200** endpoint resolves both privacy and quota limits.
2. **Client PDF Scanned OCR Limits:** Very long (>10 page) PDFs are capped at `maxPages = 10` in the browser to avoid tab OOM errors on low-RAM phones.
3. **Bangla Font/Folded Leaflet OCR:** Tiny multi-column folded paper inserts with crease shadows or small Bangla diacritics still produce OCR typos and rely on the `OCR Review` working-text editor + manual pharmacist check.
4. **Live Authenticated `0007` Storage Upload Test:** End-to-end persistence of the new `0007` columns (`sections_json`, `leaflet_documents` signed upload/download) against live Supabase awaits executing `sql_editor_phase8_meditranslate.sql` in the SQL Editor and signing in with an authenticated test account.
