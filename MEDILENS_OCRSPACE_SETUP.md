# MediLens — OCR.space Edge Function Setup Guide

**Project:** MedicineKhoj  
**Edge Function:** `medilens-ocr` ([supabase/functions/medilens-ocr/index.ts](supabase/functions/medilens-ocr/index.ts))  
**Required Supabase Secret:** `OCR_SPACE_API_KEY` (stored strictly in Supabase Edge Function Secrets — **never** in `.env.local` `VITE_*` variables or client bundles)

---

## Architecture Overview

1. **Client (`src/lib/imagePrep.ts`, `src/lib/ocr.ts`, `src/pages/MediLens.tsx`):**
   - Crops, rotates, straightens, and measures Laplacian blur sharpness in the browser.
   - Generates a size-capped `cloudBlob` (`<= 900 KB`, well inside OCR.space free tier's `1 MB` limit).
   - Calls **only** `${VITE_SUPABASE_URL}/functions/v1/medilens-ocr` (never `api.ocr.space` directly).
   - Automatically falls back to multi-pass client-side **Tesseract.js** (`runTesseractPackageOcr`) if Cloud OCR returns quota limits (`429`), timeouts (`504`), upstream errors (`502`/`503`), network failure, or if running in demo/offline mode.
   - Users can also manually select **Browser Only (Tesseract.js Offline)** in MediLens.
2. **Server (`supabase/functions/medilens-ocr/index.ts`):**
   - Reads `Deno.env.get("OCR_SPACE_API_KEY")`.
   - Validates image format (`image/jpeg`, `image/png`, `image/webp` via magic bytes) and size (`<= 1 MB`).
   - Maps MediLens language selection cleanly:
     - `eng` → OCR.space `OCREngine=2`, `language=eng`
     - `ben` → OCR.space `OCREngine=3`, `language=ben`
     - `eng+ben` → OCR.space `OCREngine=3`, `language=auto` (with internal Engine 2 English retry if auto yields empty/non-fatal failure)
   - Enforces a `15,000 ms` upstream timeout and maps upstream rate/quota (`429`), timeout (`504`), auth (`502`), and validation errors cleanly without ever exposing `OCR_SPACE_API_KEY`.
3. **Gateway Auth (`supabase/config.toml`):**
   - Sets `[functions.medilens-ocr] verify_jwt = false` so anonymous visitors and users using `sb_publishable_...` keys on public route `/app/lens` can invoke the function without legacy JWT rejections.

---

## Deploying `medilens-ocr` to Supabase (`mqcqtycbljbwkiukoswg`)

### Option A — Supabase CLI
```bash
# 1. Authenticate CLI (once) or export SUPABASE_ACCESS_TOKEN
npx supabase login

# 2. Confirm secret is set
npx supabase secrets list --project-ref mqcqtycbljbwkiukoswg

# 3. Deploy medilens-ocr (uses verify_jwt = false from supabase/config.toml)
npx supabase functions deploy medilens-ocr --project-ref mqcqtycbljbwkiukoswg --no-verify-jwt
```

### Option B — Supabase Dashboard (No CLI Login Needed)
1. Open **Supabase Dashboard → Edge Functions → Deploy a new function**.
2. Name the function **`medilens-ocr`**.
3. Copy the full contents of `supabase/functions/medilens-ocr/index.ts` into `index.ts` and click **Deploy**.
4. In the function settings, disable **Verify JWT with legacy secret** (`verify_jwt = false`) so `/app/lens` works for both anonymous and signed-in users.
5. Verify `OCR_SPACE_API_KEY` appears under **Edge Functions → Secrets**.

---

## Verification

1. Health check (`GET` — confirms `OCR_SPACE_API_KEY` is configured without revealing the key):
   ```bash
   curl "https://mqcqtycbljbwkiukoswg.supabase.co/functions/v1/medilens-ocr" \
     -H "apikey: <VITE_SUPABASE_PUBLISHABLE_KEY>"
   ```
   Expected JSON (`HTTP 200`): `{"ok":true,"service":"medilens-ocr","configured":true,...}`
2. Run live MediLens package scan verification against the deployed Edge Function before marking production OCR ready.
