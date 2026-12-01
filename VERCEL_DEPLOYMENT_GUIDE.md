# MEDICINEKHOJ — VERCEL PRODUCTION DEPLOYMENT GUIDE

**Project:** MedicineKhoj (*Find Medicines. Understand Medicines. Manage Medicines.*)  
**Developer:** RAFEUL (**DEVELOPED BY RAFEUL**)  
**Existing Supabase Project:** `https://mqcqtycbljbwkiukoswg.supabase.co` *(reused directly — do NOT create a new Supabase project)*  

---

## 1. Vercel Project Build & Root Directory Settings

When importing your GitHub repository in **Vercel → Add New → Project**:

| Setting | Value (if Git root = `medicinekhoj/`) | Value (if Git root = outer `MedicineKhoj/`) |
| :--- | :--- | :--- |
| **Framework Preset** | `Vite` | `Vite` |
| **Root Directory** | `./` *(leave default)* | `medicinekhoj` |
| **Build Command** | `npm run build` | `npm run build` |
| **Output Directory** | `dist` | `dist` |
| **Install Command** | `npm install` | `npm install` |
| **Node.js Version** | `22.x` *(LTS)* | `22.x` *(LTS)* |

> `vercel.json` is already configured inside `medicinekhoj/` with SPA rewrites (preserving `/assets/*`, `/sw.js`, `/manifest.webmanifest`, `/favicon.svg`, `/og-preview.svg`, `/robots.txt`, `/sitemap.xml`, and `/templates/*`) and security headers (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` allowing `camera=(self)` for MediLens and `geolocation=(self)` for MediFind).

---

## 2. Vercel Environment Variables (Public `VITE_*` Only)

Add the following **5 variables** in **Vercel → Project Settings → Environment Variables** for **Production** (and **Preview** if testing PR previews):

| Variable | Required? | Scope | Value Source |
| :--- | :---: | :---: | :--- |
| `VITE_SUPABASE_URL` | **Yes** | Public (`VITE_*`) | `https://mqcqtycbljbwkiukoswg.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | **Yes** | Public (`VITE_*`) | Copy your `sb_publishable_...` key from Supabase Dashboard → *Project Settings → API* |
| `VITE_CONTACT_EMAIL` | **Yes** | Public (`VITE_*`) | Your support email (currently set in `.env.local` for `/contact`) |
| `VITE_TRANSLATE_PROVIDER` | **Yes** | Public (`VITE_*`) | `mymemory` *(or `libretranslate` / `self_hosted`)* |
| `VITE_MYMEMORY_EMAIL` | Recommended | Public (`VITE_*`) | Your contact email for MyMemory ~50,000 chars/day free tier |

### Variables That MUST NOT Be Added to Vercel Frontend Env
- `OCR_SPACE_API_KEY` — **Already stored safely in Supabase Edge Function Secrets** (used only by `medilens-ocr`). Never put it in Vercel.
- `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` — **Never** add to Vercel frontend env.
- `DATABASE_URL` — **Never** add to Vercel frontend env.
- `TEST_*` QA variables — Local testing only.

---

## 3. Supabase Production URL & Auth Redirect Configuration

Right after your first Vercel deployment finishes and gives you a live domain (e.g. `https://medicinekhoj.vercel.app` or your custom domain):

1. Open **Supabase Dashboard → Authentication → URL Configuration**:  
   `https://supabase.com/dashboard/project/mqcqtycbljbwkiukoswg/auth/url-configuration`
2. Set **Site URL** to your exact production origin (no trailing slash), e.g.:
   ```text
   https://medicinekhoj.vercel.app
   ```
3. Under **Redirect URLs**, add:
   ```text
   https://medicinekhoj.vercel.app/**
   https://*.vercel.app/**
   ```
   *(If you attach a custom domain later, also add `https://yourdomain.com/**` and update **Site URL**.)*
4. Click **Save**.

> **Verify Auth Redirect Targets Match `src/lib/auth.tsx`:**
> - Signup & resend confirmation redirect to `${window.location.origin}/auth?confirmed=1`
> - Password reset redirects to `${window.location.origin}/auth?mode=reset`
> - Also ensure custom SMTP is configured under **Authentication → SMTP Settings** before high-volume user signups (Supabase's built-in emailer is rate-limited to ~2–4 emails/hour).

---

## 4. Supabase Edge Function Verification (`medilens-ocr`)

- Already deployed on `mqcqtycbljbwkiukoswg.supabase.co` with `Verify JWT with legacy secret = OFF` (`verify_jwt = false`).
- `OCR_SPACE_API_KEY` stays in **Supabase Dashboard → Edge Functions → Secrets**.
- Frontend calls `${VITE_SUPABASE_URL}/functions/v1/medilens-ocr` from Vercel with `apikey` + `Authorization`, never contacting `api.ocr.space` directly.

---

## 5. Post-Deploy Production Smoke Verification

Once deployed to Vercel:

1. Open `/` and confirm **`DEVELOPED BY RAFEUL`** branding, hero CTA, and clean navigation.
2. Verify direct deep links (SPA rewrites via `vercel.json`) + static files:
   - `/app/guide`, `/app/lens`, `/app/find`, `/app/safe`, `/app/compare`, `/app/translate`, `/contact`, `/about`, `/faq`
   - `/robots.txt`, `/sitemap.xml`, `/manifest.webmanifest`, `/sw.js`, `/favicon.svg`, `/og-preview.svg`
3. Verify unauthenticated access to `/app/script`, `/app/reminders`, `/app/expiry`, `/app/pharmacy`, and `/app/admin` redirects cleanly to `/auth?next=...`.
4. Sign in with your promoted Owner Admin account and confirm `/app/admin` opens, while a regular `user` account receives `"Access restricted"`.
5. Run a test scan on `/app/lens` (verify Network tab calls `mqcqtycbljbwkiukoswg.supabase.co/functions/v1/medilens-ocr` cleanly with `200 OK` and never calls `api.ocr.space`).
6. Test `/app/find` GPS / Mirpur discovery and `/app/translate` EN→BN translation.

---
*DEVELOPED BY RAFEUL*
