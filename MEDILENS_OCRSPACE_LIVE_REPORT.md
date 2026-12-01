# MEDICINEKHOJ — MEDILENS OCR.SPACE LIVE VERIFICATION REPORT

**Project:** MedicineKhoj (*Find Medicines. Understand Medicines. Manage Medicines.*)  
**Developer & Product Owner:** RAFEUL  
**Live Supabase Target:** `mqcqtycbljbwkiukoswg.supabase.co`  
**Deployed Edge Function:** `medilens-ocr` (`verify_jwt = false`)  
**Verification Date:** 2026-12-01  

---

## 1. Architecture & Security Verification

- **Server-side API Key Handling:** `supabase/functions/medilens-ocr/index.ts` reads `Deno.env.get("OCR_SPACE_API_KEY")` inside Supabase Edge Runtime, sends it exclusively in the `apikey` request header to `https://api.ocr.space/parse/image`, sanitizes error text via `sanitizeErrorText()`, and never exposes it in HTTP responses or logs.
- **Zero Client Key / Direct Endpoint Exposure:** Automated check in `tests/unit/medilens-edge-ocr.test.tsx` confirmed zero occurrences of `api.ocr.space`, `ocr.space` URLs, or `OCR_SPACE_API_KEY` anywhere inside `src/`. Playwright network monitoring during `tests/e2e/medilens-ocrspace-live.mjs` recorded `0` direct browser requests to `ocr.space` (all cloud OCR traffic goes strictly to `/functions/v1/medilens-ocr`).
- **Gateway & Ingress Hardening:**
  - `supabase/config.toml` configures `[functions.medilens-ocr] verify_jwt = false`, matching Dashboard deployment settings so public `/app/lens` users and `sb_publishable_...` keys can invoke the endpoint.
  - Validates HTTP methods (`OPTIONS`, `GET`, `POST` only), file magic bytes (`JPG`, `PNG`, `WEBP`), max size (`<= 1 MB` server-side; `imagePrep.ts` compresses client uploads `<= 900 KB`), `15,000 ms` upstream `AbortController` timeout (`18,000 ms` client timeout), and per-client sliding-window rate limiting (`25` POST requests / `60s`) alongside upstream `429` quota detection.
- **Unrelated Modules & RLS Preserved:** `MediScript`, `MediExpiry`, `MediTranslate`, and `leaflet.ts` remain untouched on `runOcr()`, and no database schemas or RLS policies were altered.

---

## 2. Live Edge Function & OCR.space E2E Results (`tests/e2e/medilens-ocrspace-live.mjs`)

**Command:** `node tests/e2e/medilens-ocrspace-live.mjs` (against `vite preview` + live `https://mqcqtycbljbwkiukoswg.supabase.co`)  
**Result:** **11 / 11 PASSED, 0 FAILED, 0 uncaught page errors**

| # | Check | Engine / Mode | Real Observed OCR Output / Outcome | Duration |
| :--- | :--- | :--- | :--- | :---: |
| 1 | Live Edge Function health check (`GET /functions/v1/medilens-ocr`) | Edge Runtime | `HTTP 200; configured=true; languages=eng,ben,eng+ben` | 162 ms |
| 2.1 | **Napa** package scan (English + Bangla) | `OCR.space Engine 3` (`auto`, `1125 ms`) | `"BANGLADESH PHARMACEUTICALS Napa নাপা ৫০০ মি.গ্রা. Paracetamol BP 500 mg Tablet B..."` → matched **Napa** | 2531 ms |
| 2.2 | **Ace** package scan (English + Bangla) | `OCR.space Engine 3` (`auto`, `1098 ms`) | `"BANGLADESH PHARMACEUTICALS Ace এইস ৠ০০ মি.গ্রা. Paracetamol 500 mg Tablet Square..."` → matched **Ace** | 2229 ms |
| 2.3 | **Seclo** package scan (English + Bangla) | `OCR.space Engine 3` (`auto`, `1211 ms`) | `"# BANGLADESH PHARMACEUTICALS ## Seclo সেক্লো ২০ মি.গ্রা. Omeprazole BP 20 mg Cap..."` → matched **Seclo** | 2455 ms |
| 2.4 | **Alatrol** package scan (English + Bangla) | `OCR.space Engine 3` (`auto`, `820 ms`) | `"BANGLADESH PHARMACEUTICALS Alatrol অ্যালাট্রল ১০ মি.গ্রা. Cetirizine Dihydrochlo..."` → matched **Alatrol** | 1771 ms |
| 2.5 | **Napa** package scan (Bangla-only mode) | `OCR.space Engine 3` (`ben`, `978 ms`) | `"BANGLADESH PHARMACEUTICALS নাপা ট্যাবলেট প্যারাসিটামল ৫০০ মি.গ্রা. বেক্সিমকো ফার..."` → matched **Napa** | 1805 ms |
| 3 | Blurry low-confidence warning & manual text edit | Cloud Edge + Catalogue (`eng`) | Flagged `Low clarity`; edited text (`Sergel Esomeprazole 20 mg Capsule`) → **Search Catalogue** matched **Sergel** | 1942 ms |
| 4a | Simulated Edge `HTTP 429` (`OCR_QUOTA_EXCEEDED`) fallback | Browser Tesseract.js fallback | Displayed `"Offline OCR fallback active"` + quota notice; recovered **Seclo** match | 1358 ms |
| 4b | Simulated Edge `HTTP 504` (`OCR_TIMEOUT`) fallback | Browser Tesseract.js fallback | Displayed `"Offline OCR fallback active"` + timeout notice; recovered **Seclo** match | 878 ms |
| 4c | Simulated Edge `HTTP 502` (`OCR_UPSTREAM_ERROR`) fallback | Browser Tesseract.js fallback | Displayed `"Offline OCR fallback active"` + fallback notice; recovered **Seclo** match | 1383 ms |
| 5 | Network security & runtime stability audit | Playwright network + error listeners | `0` direct `ocr.space` calls; `0` uncaught page errors | 0 ms |

---

## 3. Code Quality, Unit, Integration & Build Verification

| Check | Command | Scope | Result |
| :--- | :--- | :--- | :---: |
| TypeScript | `npm run typecheck` (`tsc --noEmit`) | Entire TypeScript codebase | **PASS** (0 errors) |
| ESLint | `npm run lint` (`eslint .`) | Entire repository including Edge Function & E2E script | **PASS** (0 errors, 0 warnings) |
| Unit & PGlite RLS Suite | `npm test` (`vitest run`) | **10 files / 101 tests** (including `tests/unit/medilens-edge-ocr.test.tsx` 6/6 & `tests/integration/rls.test.ts` 21/21) | **PASS** (101 / 101) |
| Production Build | `npm run build` (`vite build`) | Production bundle (`184` modules) | **PASS** (2.73 s) |
| Edge Runtime Simulation | Local TS transpiled unit check | `GET`, `OPTIONS`, `405`, `400`, `200`, `504` timeout, upstream `429`, per-IP burst `429` | **PASS** |

---

## 4. Files Added / Updated for MediLens OCR.space Integration

- [supabase/functions/medilens-ocr/index.ts](supabase/functions/medilens-ocr/index.ts) — Server-side OCR.space Edge Function (`Deno.env.get("OCR_SPACE_API_KEY")`).
- [supabase/config.toml](supabase/config.toml) — Sets `[functions.medilens-ocr] verify_jwt = false`.
- [src/lib/imagePrep.ts](src/lib/imagePrep.ts) — Adds `cloudBlob` (`<= 900 KB`) compression for OCR.space free-tier compliance.
- [src/lib/ocr.ts](src/lib/ocr.ts) — Adds `invokeEdgeOcr()`, `computeCloudOcrConfidence()`, and unified `runPackageOcr()` with Tesseract.js (`runTesseractPackageOcr()`) fallback.
- [src/pages/MediLens.tsx](src/pages/MediLens.tsx) — Adds OCR engine mode selector, fallback notice UI, engine indicator pills, and low-confidence + manual catalogue workflow.
- [MEDILENS_OCRSPACE_SETUP.md](MEDILENS_OCRSPACE_SETUP.md) — Setup & deployment reference.
- [tests/unit/medilens-edge-ocr.test.tsx](tests/unit/medilens-edge-ocr.test.tsx) — Unit & UI tests for security, confidence capping, `429`/`504`/`AbortError`/`502` handling, and fallback.
- [tests/e2e/medilens-ocrspace-live.mjs](tests/e2e/medilens-ocrspace-live.mjs) — Live Playwright E2E suite against deployed `medilens-ocr`.

---
*DEVELOPED BY RAFEUL*
