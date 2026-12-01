# MedicineKhoj — Production Deployment Guide (Supabase + Vercel)

**Project:** MedicineKhoj (`medicinekhoj/`)  
**Developer:** Rafeul (**DEVELOPED BY RAFEUL**)  
**Target Supabase Project:** `https://mqcqtycbljbwkiukoswg.supabase.co`

---

## 1. Pre-Deployment Supabase Steps

1. **Apply Phase 10 Pharmacy Onboarding Migration (`0009`):**
   - Open Supabase SQL Editor for project `mqcqtycbljbwkiukoswg`.
   - Copy and run the entire contents of `supabase/sql_editor_phase10_pharmacy_onboarding.sql` (migrations `0001`–`0008` are already live).
   - Confirm `"Success. No rows returned"` (schema cache reloads automatically via `notify pgrst, 'reload schema'`).

2. **Promote Owner Account to `admin`:**
   - Register your owner account in the app (`/auth`).
   - Run in Supabase SQL Editor:
     ```sql
     update public.profiles
     set role = 'admin'
     where id = (select id from auth.users where email = 'YOUR_ADMIN_EMAIL' limit 1);
     ```

3. **Configure Authentication Redirects & Custom SMTP:**
   - Open **Supabase Dashboard -> Authentication -> URL Configuration**:
     - Set **Site URL** to your production Vercel domain (e.g., `https://medicinekhoj.vercel.app` or your custom domain).
     - Add `https://YOUR-DOMAIN/**` to **Redirect URLs**.
   - Open **Supabase Dashboard -> Project Settings -> Authentication -> SMTP Settings**:
     - Configure a reliable SMTP provider (e.g., Resend or Brevo free tier) before public launch, as Supabase's built-in mailer is strictly rate-limited for testing (~2–4 emails/hour).

---

## 2. Vercel Deployment Steps (Run Only After Owner Approval)

1. **Create / Link Project:**
   - Root Directory: `medicinekhoj`
   - Framework Preset: `Vite`
   - Build Command: `npm run build`
   - Output Directory: `dist`

2. **Configure Vercel Environment Variables (Production & Preview):**
   - `VITE_SUPABASE_URL` = `https://mqcqtycbljbwkiukoswg.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = *(your `sb_publishable_...` key — NEVER use `SUPABASE_SECRET_KEY`)*
   - `VITE_CONTACT_EMAIL` = *(your public support email)*
   - `VITE_TRANSLATE_PROVIDER` = `mymemory` *(or `libretranslate` / `self_hosted`)*
   - `VITE_MYMEMORY_EMAIL` = *(your email for free ~50k chars/day MyMemory quota, or `VITE_LIBRETRANSLATE_URL` / `VITE_SELF_HOSTED_TRANSLATE_URL`)*

3. **Deploy Command (after explicit owner sign-off):**
   ```bash
   cd medicinekhoj
   npx vercel --prod
   ```

4. **Post-Deployment Smoke Verification:**
   - Confirm `/`, `/about`, `/faq`, `/contact`, `/robots.txt`, `/sitemap.xml`, `/og-preview.svg`, and `/manifest.webmanifest` load with HTTPS.
   - Sign in with the admin account, open `/app/admin`, verify `Coverage` & `Pharmacies` tabs, and run `npm run supabase:verify`.
