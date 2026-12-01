# MedicineKhoj — API & External Services Credential Checklist (Phase 10)

**Generated:** 2026-12-01  
**Audit Command Executed:** `npm --prefix medicinekhoj run verify:apis`  
**Rule:** Secret keys are NEVER placed in frontend `VITE_*` variables or committed to Git. `.env.local` is local-only; Vercel Environment Variables hold deployment values.

---

## 1. Service-by-Service Integration Matrix

| # | Service | Feature Using It | API Key Required? | Configured Now? | Connection Test Result | Free Tier & Limits | Billing Required? | Mandatory for Launch? |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :---: | :---: |
| 1 | **Supabase (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`)** | Auth, Postgres DB, RLS, Private Storage buckets | Yes (public URL + publishable key) | **YES** (`mqcqtycbljbwkiukoswg.supabase.co`) | **PASS** (187ms; 21/21 tables, Auth HTTP 200) | Free tier: 500MB DB, 1GB Storage, 50k MAU | No | **MANDATORY** |
| 2 | **Supabase Postgres URI (`DATABASE_URL`)** | CLI SQL migration runner (`npm run supabase:migrate`) | Yes (server/CLI only) | **NOT SET** | N/A (migrations executed cleanly via SQL Editor Option B) | Included in Supabase project | No | Optional (CLI only; never prefix `VITE_`) |
| 3 | **Supabase Secret Key (`SUPABASE_SECRET_KEY`)** | CLI bulk medicine importer (`scripts/import-medicines.ts`) | Yes (server/CLI only) | **NOT SET** | N/A (Admin UI import uses authenticated admin RLS) | Included in Supabase project | No | Optional (CLI bulk import only) |
| 4 | **OpenStreetMap / Overpass API** | MediFind map tiles & live community pharmacy discovery | No | Automatic (`overpass-api.de` & `tile.openstreetmap.org`) | **WARN** (12s timeout on single probe — public Overpass rate-limits/throttles heavy queries) | Fair-use free public API; rate-limited under load | No | Built-in (free); graceful error UI if throttled |
| 5 | **MyMemory Translation API (`VITE_TRANSLATE_PROVIDER=mymemory`, optional `VITE_MYMEMORY_EMAIL`)** | MediTranslate default English→Bangla translation | Optional email increases daily limit | Default active; `VITE_MYMEMORY_EMAIL` **NOT SET** | **PASS** (1435ms -> `"প্যারাসিটামল ট্যাবলেট"`) | ~5,000 chars/day anonymous; ~50,000 chars/day with valid `VITE_MYMEMORY_EMAIL` | No | Optional config (upgrade recommended via `VITE_MYMEMORY_EMAIL` or self-hosted) |
| 6 | **Self-Hosted BanglaT5 / NLLB / LibreTranslate (`VITE_TRANSLATE_PROVIDER`, `VITE_LIBRETRANSLATE_URL`, `VITE_SELF_HOSTED_TRANSLATE_URL`)** | High-volume privacy-preserving EN→BN translation | Depends on host | **NOT SET** | Not active (`mymemory` active by default) | Free open-source self-hosted (requires VPS/Docker RAM: ~1.5–4GB for BanglaT5/NLLB/LibreTranslate) | Infra cost if hosted | Optional upgrade |
| 7 | **Tesseract.js (`eng`, `ben`)** | MediLens, MediScript, MediTranslate browser OCR | No | Automatic | **PASS** (verified in Vitest + Playwright phases) | Free Apache-2.0 client-side WASM; language traineddata loaded from jsDelivr CDN | No | Built-in (no key) |
| 8 | **Google Maps Directions URLs** | MediFind `"Get directions"` external link | No (uses `maps.google.com/?q=...`) | Automatic | **PASS** (standard web intent URL) | Free unlimited web links | No | Built-in (no key) |
| 9 | **Browser / PWA Notifications (`sw.js`)** | MediReminder local notifications | No (client-side Notification API + SW; no server VAPID push) | Built-in | **PASS** (graceful unsupported/denied handling verified) | Free browser API (requires browser/PWA running) | No | Built-in |
| 10 | **Public Support Contact (`VITE_CONTACT_EMAIL`)** | Contact & Support page (`src/pages/Static.tsx`) | Email string (no key) | **NOT SET** | Renders `"Pending launch config"` status cleanly | Free | No | **REQUIRES USER ACTION** before public promo |
| 11 | **Vercel Hosting & Custom Domain + Supabase Auth Redirects** | Production web deployment & email confirmation callbacks | Vercel account | **PENDING DEPLOYMENT** | Static `vercel.json` + SPA rewrites validated locally (`vite preview`) | Vercel Hobby free tier: 100GB bandwidth | No | **REQUIRES USER APPROVAL** before deploying |

---

## 2. Exact Environment Variables Requiring User Action / Optional Upgrade

### A. Recommended Before Public Announcement
1. **`VITE_CONTACT_EMAIL`** *(Required for public Contact page)*
   - **Purpose:** Displays an official MedicineKhoj support inbox on `/contact` instead of `"Pending launch config"`.
   - **Where to set:** `medicinekhoj/.env.local` + Vercel Project Settings -> Environment Variables.
   - **Example:** `VITE_CONTACT_EMAIL=support@yourdomain.com`

2. **`VITE_MYMEMORY_EMAIL`** *(Free 10x translation quota upgrade, OR switch to self-hosted)*
   - **Purpose:** Increases MyMemory free EN→BN limit from ~5,000 to ~50,000 characters/day (URL: https://mymemory.translated.net/doc/usagelimits.php).
   - **Where to set:** `medicinekhoj/.env.local` + Vercel Environment Variables.
   - **Alternative (`VITE_TRANSLATE_PROVIDER=libretranslate` or `self_hosted`):** Deploy LibreTranslate (`https://libretranslate.com/`) or NLLB/BanglaT5 on a backend server and set `VITE_LIBRETRANSLATE_URL` / `VITE_SELF_HOSTED_TRANSLATE_URL`.

### B. Required During Deployment (Vercel + Supabase Dashboard)
3. **Vercel Environment Variables (set cleanly before `vercel --prod`):**
   - `VITE_SUPABASE_URL` (from Supabase Dashboard -> Project Settings -> API)
   - `VITE_SUPABASE_PUBLISHABLE_KEY` (from Supabase Dashboard -> Project Settings -> API)
   - `VITE_CONTACT_EMAIL`
   - `VITE_TRANSLATE_PROVIDER` (default `mymemory`)
   - `VITE_MYMEMORY_EMAIL` (if using MyMemory)
4. **Supabase Authentication URL & Email SMTP (Supabase Dashboard):**
   - **Official URL:** `https://supabase.com/dashboard/project/mqcqtycbljbwkiukoswg/auth/url-configuration`
   - **Action:** Set **Site URL** to your production Vercel domain (`https://...vercel.app` or custom domain) and add `https://.../**` to **Redirect URLs** so sign-up confirmation and password reset links work on production.
   - **Email Rate Limit Note:** Supabase default built-in SMTP permits only ~2–4 emails/hour; configure free Resend/Brevo/Gmail SMTP under *Project Settings -> Authentication -> SMTP Settings* before onboarding more than a handful of live users.

### C. CLI Admin Tools Only (Never Put in Frontend / Vercel Client Env)
- `DATABASE_URL`: Supabase Dashboard -> *Connect -> Session Pooler URI* (only if running `npm run supabase:migrate` instead of the SQL Editor).
- `SUPABASE_SECRET_KEY`: Supabase Dashboard -> *Project Settings -> API -> Service role key* (only if running CLI `scripts/import-medicines.ts`).
