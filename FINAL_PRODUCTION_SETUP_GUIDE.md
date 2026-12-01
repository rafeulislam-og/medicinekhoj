# MedicineKhoj — Final Production Configuration & Launch Setup Guide

**Developer & Product Owner:** Rafeul (**DEVELOPED BY RAFEUL**)  
**Tagline:** Find Medicines. Understand Medicines. Manage Medicines.  
**Target Supabase Project:** `https://mqcqtycbljbwkiukoswg.supabase.co`  
**Security Rule:** Keep `.env.local` out of Git (`medicinekhoj/.gitignore` already ignores `.env*`), never paste secret keys into chat, and never put `DATABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or `TEST_*` passwords in browser-exposed `VITE_*` variables or Vercel client settings.

---

## 1. Complete Inventory of Environment Variables

Every variable below was verified directly against `src/lib/`, `src/pages/`, `scripts/`, `tests/`, and `.env.example`:

| Exact Variable Name | Mandatory? | Public (`VITE_*`) or Server/Local-Only? | Official Signup / Config URL | Free Tier & Limitations | Used By |
| :--- | :---: | :--- | :--- | :--- | :--- |
| `VITE_SUPABASE_URL` | **Mandatory** | Public (`VITE_*` safe for browser bundle) | `https://supabase.com/dashboard/project/mqcqtycbljbwkiukoswg/settings/api` | Supabase Free tier: 500 MB Postgres DB, 1 GB Storage, 50,000 MAUs | `src/lib/supabase.ts`, `scripts/*`, `tests/e2e/*` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` *(aliases accepted: `VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY`, `VITE_SUPABASE_ANON_KEY`)* | **Mandatory** | Public (`VITE_*` safe; RLS enforces all access) | `https://supabase.com/dashboard/project/mqcqtycbljbwkiukoswg/settings/api` | Row-Level Security applies to every API request | `src/lib/supabase.ts`, `scripts/*`, `tests/e2e/*` |
| `VITE_CONTACT_EMAIL` | **Mandatory before public promo** | Public (`VITE_*` shown on `/contact`) | Your domain/email provider (e.g., Zoho Mail, ImprovMX, Cloudflare Email Routing, Gmail) | Cloudflare Email Routing / ImprovMX: free forwarding; Gmail: free | `src/pages/Static.tsx` (`/contact`) |
| `VITE_TRANSLATE_PROVIDER` | Optional (defaults to `mymemory`) | Public (`VITE_*`) | See Section 4 (`mymemory`, `libretranslate`, `self_hosted`, `none`) | Controls MediTranslate active engine | `src/lib/translate.ts`, `scripts/verify-apis.ts` |
| `VITE_MYMEMORY_EMAIL` | Optional (recommended if using `mymemory`) | Public (`VITE_*` query param `de=`) | https://mymemory.translated.net/doc/usagelimits.php | Without email: ~5,000 chars/day. With valid email: ~50,000 chars/day free | `src/lib/translate.ts` |
| `VITE_LIBRETRANSLATE_URL` | Optional (required only if `VITE_TRANSLATE_PROVIDER=libretranslate`) | Public (`VITE_*`) | https://libretranslate.com/ (or self-hosted Docker URL) | Public `libretranslate.com` requires paid API key; self-hosted Docker is free open-source | `src/lib/translate.ts` |
| `VITE_SELF_HOSTED_TRANSLATE_URL` | Optional (required only if `VITE_TRANSLATE_PROVIDER=self_hosted`, `banglat5`, or `nllb`) | Public (`VITE_*`) | Your VPS / Cloud Run / Hugging Face Inference endpoint | Free open-source model weights; hosting costs depend on server | `src/lib/translate.ts` |
| `DATABASE_URL` | Optional (CLI migrations only) | **Server / Local-only ONLY** (NEVER `VITE_*`, NEVER Vercel frontend) | `https://supabase.com/dashboard/project/mqcqtycbljbwkiukoswg/settings/database` (*Connect -> Session Pooler*) | Direct Postgres connection; not needed when running SQL via Supabase SQL Editor | `scripts/migrate-supabase.ts` |
| `SUPABASE_SECRET_KEY` *(alias: `SUPABASE_SERVICE_ROLE_KEY`)* | Optional (CLI medicine import only) | **Server / Local-only ONLY** (blocked from browser by `isForbiddenSecretKey()`) | `https://supabase.com/dashboard/project/mqcqtycbljbwkiukoswg/settings/api` | Bypasses RLS — strictly CLI/server only | `scripts/import-medicines.ts` |
| `TEST_USER_A_EMAIL` / `TEST_USER_A_PASSWORD` | Optional (live 2-user QA only) | **Local-only ONLY** (remove/leave unset in Vercel) | Create in live `/auth` or Supabase Auth Dashboard | Standard authenticated `user` role account | `tests/e2e/auth-live.mjs`, `verify-phase7-live.ts`, `verify-phase8-live.ts`, `verify-phase9-live.ts` |
| `TEST_USER_B_EMAIL` / `TEST_USER_B_PASSWORD` | Optional (live 2-user QA only) | **Local-only ONLY** | Create in live `/auth` or Supabase Auth Dashboard | Second standard `user` role account to prove isolation | `tests/e2e/auth-live.mjs`, `verify-phase7-live.ts`, `verify-phase8-live.ts`, `verify-phase9-live.ts` |
| `TEST_PHARMACY_EMAIL` / `TEST_PHARMACY_PASSWORD` | Optional (live pharmacy RLS QA only) | **Local-only ONLY** | Create via `/auth` choosing **Pharmacy owner** | Tests that pharmacy owners cannot self-approve (`approved = true`) | `scripts/verify-phase10-live.ts` |
| `TEST_ADMIN_EMAIL` / `TEST_ADMIN_PASSWORD` | Optional (present in script env check) | **Local-only ONLY** | Owner admin account promoted in `public.profiles` | Note: currently `verify-phase10-live.ts` reads `TEST_ADMIN_EMAIL`/`TEST_ADMIN_PASSWORD` as a paired gate alongside `TEST_PHARMACY_*` before running the owner self-approval denial check | `scripts/verify-phase10-live.ts` |

> **Built-in free services requiring NO API keys:**
> - **Tesseract.js (`eng`, `ben`)** OCR runs client-side in the browser (MIT/Apache-2.0; language traineddata cached from jsDelivr CDN).
> - **OpenStreetMap & Overpass API** map tiles & community pharmacy lookups (`https://overpass-api.de/api/interpreter`, free fair-use limits).
> - **Google Maps Directions** uses standard `https://www.google.com/maps/search/?api=1&query=...` links.

---

## 2. Configure `VITE_CONTACT_EMAIL`

Currently `/contact` (`src/pages/Static.tsx`) reads `import.meta.env.VITE_CONTACT_EMAIL` and displays `"Pending launch config"` when unset.

- **Mandatory?** Yes before public promotion so users can report data corrections or request pharmacy support.
- **Public vs Secret:** Public (embedded in the `/contact` page UI as a `mailto:` link).
- **Free options:**
  - Use a dedicated Gmail address (e.g., `medicinekhoj.support@gmail.com`) OR free custom-domain email forwarding via **Cloudflare Email Routing** (https://dash.cloudflare.com/) / **ImprovMX** (https://improvmx.com/).
- **Where to set:**
  1. In `medicinekhoj/.env.local`:
     ```env
     VITE_CONTACT_EMAIL=support@yourdomain.com
     ```
  2. In Vercel -> *Project Settings -> Environment Variables* (Section 12).
- **How to test:**
  1. Restart `npm --prefix medicinekhoj run build` and `npm --prefix medicinekhoj run preview`.
  2. Open `/contact` in your browser and confirm the pill changes from **Pending launch config** to **Configured** with a working clickable `mailto:` link.

---

## 3. Configure `VITE_MYMEMORY_EMAIL` (10× Free Translation Quota Boost)

By default, MediTranslate uses `VITE_TRANSLATE_PROVIDER=mymemory`, which sends requests to `https://api.mymemory.translated.net/get`.

- **Mandatory?** Optional, but strongly recommended if keeping `mymemory` for launch.
- **Official limits page:** https://mymemory.translated.net/doc/usagelimits.php
- **Free-tier difference:**
  - Without `VITE_MYMEMORY_EMAIL`: ~5,000 characters/day (shared IP limit).
  - With a valid contact email in `VITE_MYMEMORY_EMAIL`: ~50,000 characters/day for free (`de=` parameter in `src/lib/translate.ts`).
- **Public vs Secret:** Public (`VITE_MYMEMORY_EMAIL` is included in browser API query parameters; use a dedicated support/service email rather than a personal private email).
- **Where to set:**
  ```env
  VITE_TRANSLATE_PROVIDER=mymemory
  VITE_MYMEMORY_EMAIL=support@yourdomain.com
  ```

---

## 4. Translation Provider Selection & Live Connection Testing

`src/lib/translate.ts` supports four explicit configurations via `VITE_TRANSLATE_PROVIDER`:

| Value | Behavior | Required Extra Env Variable | Recommended Use Case |
| :--- | :--- | :--- | :--- |
| `mymemory` *(default)* | Calls free MyMemory REST API | Optional `VITE_MYMEMORY_EMAIL` | Immediate zero-infra launch for non-personal leaflet text |
| `libretranslate` | Calls `<VITE_LIBRETRANSLATE_URL>/translate` | `VITE_LIBRETRANSLATE_URL` (e.g. `https://translate.yourdomain.com`) | Best free open-source **self-hosted** option (Docker, no third-party data sharing) |
| `self_hosted` *(also accepts `banglat5` / `nllb`)* | POSTs `{ text, source_lang, target_lang }` to your custom NMT API | `VITE_SELF_HOSTED_TRANSLATE_URL` | Higher medical Bangla accuracy with NLLB-200 / BanglaT5 on your own server |
| `none` | Disables translation API cleanly (`TranslationUnavailableError`) | None | OCR + original text extraction only without external translation calls |

- **How to test the active translation integration live:**
  1. Run:
     ```bash
     npm --prefix medicinekhoj run verify:apis
     ```
     Confirm the output line `PASS  Configured Translation Provider (MediTranslate)` shows Bangla output (e.g., `"প্যারাসিটামল ট্যাবলেট"`).
  2. Open `/app/translate` in the browser, paste or upload a short medicine leaflet snippet, and verify English-to-Bangla output renders clearly marked as `Machine-generated · Not pharmacist-reviewed`.

---

## 5. Supabase Production Site URL

Once you have a Vercel deployment URL (e.g., `https://medicinekhoj.vercel.app`) or custom domain (`https://medicinekhoj.com`):

1. Open Supabase Authentication URL Configuration:  
   `https://supabase.com/dashboard/project/mqcqtycbljbwkiukoswg/auth/url-configuration`
2. Set **Site URL** to your primary HTTPS production URL (no trailing slash):
   - Initial Vercel URL example: `https://medicinekhoj.vercel.app`
   - Or once custom domain is ready: `https://medicinekhoj.com`
3. Click **Save**.

> **Why this matters:** Any email verification or password reset link whose `redirect_to` isn't matched defaults back to **Site URL**. Keeping it set to `http://localhost:5173` in production breaks live user email confirmations.

---

## 6. Supabase Authentication Redirect URLs

In `src/lib/auth.tsx`:
- Sign-up confirmation redirects to: `${window.location.origin}/auth?confirmed=1`
- Resend confirmation redirects to: `${window.location.origin}/auth?confirmed=1`
- Password reset redirects to: `${window.location.origin}/auth?mode=reset`

Add **all** allowed callback patterns inside `https://supabase.com/dashboard/project/mqcqtycbljbwkiukoswg/auth/url-configuration` under **Redirect URLs**:

```text
https://YOUR-VERCEL-PROJECT.vercel.app/**
https://YOUR-CUSTOM-DOMAIN.com/**
https://www.YOUR-CUSTOM-DOMAIN.com/**
http://localhost:5173/**
http://127.0.0.1:4183/**
```

*(Optionally remove `http://localhost:5173/**` and `http://127.0.0.1:4183/**` once local QA is finished, or keep them only if developing locally.)*

---

## 7. Custom SMTP Setup & Real Email Confirmation Testing

Supabase's built-in default mailer is intended only for initial development and is strictly throttled (typically ~2–4 emails/hour and can land in spam). **For public user sign-ups and password resets, configure Custom SMTP:**

1. **Free-Tier SMTP Options (No Card Required):**
   - **Resend** (`https://resend.com/`): Free tier up to 3,000 emails/month (100/day); supports SMTP host `smtp.resend.com` (requires domain DNS verification).
   - **Brevo (formerly Sendinblue)** (`https://www.brevo.com/`): Free tier up to 300 emails/day; supports SMTP relay `smtp-relay.brevo.com` (port `587`).
2. **Configure in Supabase Dashboard:**
   - Open `https://supabase.com/dashboard/project/mqcqtycbljbwkiukoswg/auth/smtp`
   - Toggle **Enable Custom SMTP** ON.
   - Enter your provider's **Sender email** (e.g., `noreply@yourdomain.com`), **Sender name** (`MedicineKhoj`), **Host**, **Port** (`587` or `465`), **Username**, and **SMTP Password / API Key** (stored securely inside Supabase, never in `.env.local` or Vercel).
   - Set **Minimum interval per user** (e.g., `60` seconds) and click **Save**.
3. **Test Real Email Confirmation & Password Reset:**
   - Open your deployed `/auth` page in a fresh incognito window.
   - Register with a real test inbox, confirm receipt of the **Confirm your signup** email, click the link -> verify it lands on `/auth` showing **`Email confirmed! You can now continue.`** and signs in.
   - Test **Forgot password** -> click recovery email link -> verify `/auth?mode=reset` unlocks **Set new password**.

---

## 8. Exact Environment Variables Used by Live QA & RLS Scripts

Inspected directly from the project files (never guessed):

| Exact Script File | NPM Script Command | Exact Environment Variables Checked |
| :--- | :--- | :--- |
| `tests/e2e/auth-live.mjs` | `npm --prefix medicinekhoj run test:auth` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` *(or `VITE_SUPABASE_ANON_KEY`)*, `TEST_USER_A_EMAIL`, `TEST_USER_A_PASSWORD`, `TEST_USER_B_EMAIL`, `TEST_USER_B_PASSWORD` |
| `scripts/verify-phase7-live.ts` | `npm --prefix medicinekhoj run supabase:verify-expiry` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `TEST_USER_A_EMAIL`, `TEST_USER_A_PASSWORD`, `TEST_USER_B_EMAIL`, `TEST_USER_B_PASSWORD` |
| `scripts/verify-phase8-live.ts` | `npm --prefix medicinekhoj run supabase:verify-translate` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `TEST_USER_A_EMAIL`, `TEST_USER_A_PASSWORD`, `TEST_USER_B_EMAIL`, `TEST_USER_B_PASSWORD` |
| `scripts/verify-phase9-live.ts` | `npm --prefix medicinekhoj run supabase:verify-safe-compare` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `TEST_USER_A_EMAIL`, `TEST_USER_A_PASSWORD`, `TEST_USER_B_EMAIL`, `TEST_USER_B_PASSWORD` |
| `scripts/verify-phase10-live.ts` | `npm --prefix medicinekhoj run supabase:verify-pharmacy` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `TEST_PHARMACY_EMAIL`, `TEST_PHARMACY_PASSWORD`, `TEST_ADMIN_EMAIL`, `TEST_ADMIN_PASSWORD` |

> **Important Note on `verify-phase10-live.ts`:** Check 5 executes when **all four** (`TEST_PHARMACY_EMAIL`, `TEST_PHARMACY_PASSWORD`, `TEST_ADMIN_EMAIL`, `TEST_ADMIN_PASSWORD`) are present in `.env.local` (even though it only logs in as `TEST_PHARMACY_*` to assert self-approval fails, requiring no admin mutation of existing pharmacies).

---

## 9. Secure Creation & Verification of Test Accounts (Local QA Only)

Never put `TEST_*` passwords in Vercel, Git, or public reports, and **never** use disposable bouncing fake emails (to protect your Supabase email reputation).

1. **Create test accounts safely in Supabase Dashboard (avoids SMTP bounce/rate limits):**
   - Open `https://supabase.com/dashboard/project/mqcqtycbljbwkiukoswg/auth/users` -> click **Add user -> Create new user**.
   - Create up to 3 accounts you personally control (e.g., Gmail `+` aliases of your own email if your inbox supports `+` tags, with **Auto Confirm User** checked):
     - User A (`role = 'user'` by default)
     - User B (`role = 'user'` by default)
     - Pharmacy Tester (`role = 'pharmacy'`): create user, then run in SQL Editor:
       ```sql
       update public.profiles
       set role = 'pharmacy'
       where id = (select id from auth.users where email = 'YOUR_PHARMACY_TEST_EMAIL' limit 1);
       ```
2. **Add temporarily to `medicinekhoj/.env.local` ONLY (never Vercel):**
   ```env
   TEST_USER_A_EMAIL=...
   TEST_USER_A_PASSWORD=...
   TEST_USER_B_EMAIL=...
   TEST_USER_B_PASSWORD=...
   TEST_PHARMACY_EMAIL=...
   TEST_PHARMACY_PASSWORD=...
   TEST_ADMIN_EMAIL=YOUR_OWNER_ADMIN_EMAIL
   TEST_ADMIN_PASSWORD=YOUR_OWNER_ADMIN_PASSWORD
   ```
3. **Run all live multi-user & browser tests:**
   ```bash
   npm --prefix medicinekhoj run test:auth
   npm --prefix medicinekhoj run supabase:verify-expiry
   npm --prefix medicinekhoj run supabase:verify-translate
   npm --prefix medicinekhoj run supabase:verify-safe-compare
   npm --prefix medicinekhoj run supabase:verify-pharmacy
   ```
4. **Clean up before public launch:**
   - Remove all `TEST_*` lines from `medicinekhoj/.env.local`.
   - Delete any temporary test users from **Supabase Auth -> Users** (`on delete cascade` cleans up their temporary rows cleanly).

---

## 10. Secure Assignment & Verification of Owner `admin` Role

Self-signup cannot grant `admin` (`handle_new_user()` restricts sign-up metadata to `'user'` or `'pharmacy'`, and `protect_role()` blocks client-side role updates by non-admins). Promotion must happen once from SQL Editor:

1. Register and confirm your personal owner account via `/auth` in MedicineKhoj.
2. Open `https://supabase.com/dashboard/project/mqcqtycbljbwkiukoswg/sql/new` and run:
   ```sql
   update public.profiles
   set role = 'admin'
   where id = (
     select id from auth.users
     where email = 'RAFEUL_OWNER_EMAIL@example.com'
     limit 1
   );
   ```
3. Verify the role change and trigger audit record immediately in SQL Editor:
   ```sql
   select p.id, u.email, p.role
   from public.profiles p
   join auth.users u on u.id = p.id
   where p.role = 'admin';

   select action, table_name, record_id, details, created_at
   from public.audit_logs
   where table_name = 'profiles' and action = 'role_change'
   order by created_at desc
   limit 5;
   ```
4. Sign out and sign back in on the app, then visit `/app/admin`:
   - Confirm the **Admin** link appears in the sidebar and all 9 admin tabs (`Import`, `Catalogue`, `Clinical Review`, `Coverage`, `Interactions`, `Pharmacies`, `Areas`, `Users`, `Audit`) load cleanly.

---

## 11. Vercel Project Configuration

MedicineKhoj lives inside the `medicinekhoj/` subdirectory and already includes `medicinekhoj/vercel.json` (SPA rewrites + security headers).

- **Official URL:** https://vercel.com/new
- **Free Tier (`Hobby`):** Free for personal/non-commercial launch evaluation (100 GB bandwidth/month; check Vercel Pro if commercial healthcare revenue/team seats apply).
- **Exact Build Settings:**
  - **Root Directory:** `medicinekhoj`
  - **Framework Preset:** `Vite`
  - **Build Command:** `npm run build` *(executes `tsc --noEmit && vite build`)*
  - **Output Directory:** `dist`
  - **Install Command:** `npm install`

---

## 12. Production Environment Variables in Vercel

Add **ONLY** client-safe `VITE_*` variables inside Vercel -> *Project Settings -> Environment Variables* (select **Production** & **Preview**):

| Variable in Vercel | Required? | Notes |
| :--- | :---: | :--- |
| `VITE_SUPABASE_URL` | **Yes** | `https://mqcqtycbljbwkiukoswg.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | **Yes** | Your `sb_publishable_...` key from Supabase API settings |
| `VITE_CONTACT_EMAIL` | **Yes** | Your public support inbox |
| `VITE_TRANSLATE_PROVIDER` | Optional (`mymemory` default) | `mymemory` / `libretranslate` / `self_hosted` / `none` |
| `VITE_MYMEMORY_EMAIL` | Recommended if `mymemory` | Free 50k chars/day quota email |
| `VITE_LIBRETRANSLATE_URL` | Only if `libretranslate` | Your LibreTranslate HTTPS endpoint |
| `VITE_SELF_HOSTED_TRANSLATE_URL` | Only if `self_hosted` | Your NMT HTTPS endpoint |

**NEVER add to Vercel frontend environment variables:**
- `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY`
- `DATABASE_URL`
- `TEST_USER_A_*`, `TEST_USER_B_*`, `TEST_PHARMACY_*`, `TEST_ADMIN_*`
- SMTP passwords

---

## 13. Custom Domain & HTTPS Setup

1. **Add Domain in Vercel:**
   - Open Vercel Project -> *Settings -> Domains* -> enter `medicinekhoj.com` (or your chosen domain) and `www.medicinekhoj.com`.
2. **Configure DNS at Your Registrar:**
   - Apex (`@`): `A` record pointing to Vercel's shown IP (`76.76.21.21` or whatever Vercel currently displays in the Domains UI).
   - `www`: `CNAME` record pointing to `cname.vercel-dns.com`.
3. **Automatic HTTPS:**
   - Vercel automatically provisions and renews free Let's Encrypt TLS certificates once DNS propagates.
4. **Update Post-Domain References:**
   - Update Supabase **Site URL** and **Redirect URLs** (Sections 5 & 6) to your custom HTTPS domain.
   - Optionally update `<loc>` URLs in `public/sitemap.xml` and `og:image` in `index.html` from relative paths to absolute `https://YOUR-DOMAIN/...` URLs before final production rebuild.

---

## 14. Owner Manual Pre-Launch Action Checklist

| Step | Action Required by Rafeul | Mandatory for Public Launch? | Done? |
| :---: | :--- | :---: | :---: |
| 1 | Set `VITE_CONTACT_EMAIL` in `medicinekhoj/.env.local` & Vercel | **Yes** | [ ] |
| 2 | Choose translation engine (`VITE_MYMEMORY_EMAIL` or self-hosted `VITE_TRANSLATE_PROVIDER`) and run `npm --prefix medicinekhoj run verify:apis` | Recommended | [ ] |
| 3 | Sign up your personal owner account on `/auth` and promote `role = 'admin'` via SQL Editor (Section 10) | **Yes** | [ ] |
| 4 | Verify `/app/admin` access and optionally create local `TEST_*` users to run `test:auth` & `supabase:verify-*` live 2-user checks, then delete `TEST_*` keys & test accounts | Optional (Strongly Recommended) | [ ] |
| 5 | Configure Vercel project (`Root Directory: medicinekhoj`, `VITE_*` env vars only) — **wait until you approve deployment** | **Yes (at launch)** | [ ] |
| 6 | Set Supabase Production **Site URL** and **Redirect URLs** to the Vercel/custom domain | **Yes (at launch)** | [ ] |
| 7 | Configure Custom SMTP (Resend/Brevo) in Supabase and verify real signup confirmation + password reset emails | **Yes (for public traffic)** | [ ] |
| 8 | Attach custom domain DNS & confirm HTTPS padlock in Vercel | Optional / Custom Domain | [ ] |
| 9 | Have legal counsel review `/privacy`, `/terms`, `/disclaimer`, and import expanded authorized DGDA/manufacturer CSVs via Admin | **Yes (commercial launch)** | [ ] |
