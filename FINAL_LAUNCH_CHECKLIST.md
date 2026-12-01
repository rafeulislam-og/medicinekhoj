# MedicineKhoj — Final Controlled Public Launch Checklist

**Developer & Owner:** Rafeul (**DEVELOPED BY RAFEUL**)  
**Status Legend:** `PASS` · `FAIL` · `PENDING` · `REQUIRES USER ACTION` · `NOT APPLICABLE`

---

## 1. Engineering, QA & Security Gates

| Gate Item | Status | Verification Evidence |
| :--- | :---: | :--- |
| All 9 Core Modules Functional (MediLens, MediFind, MediGuide, MediScript, MediReminder, MediExpiry, MediTranslate, MediSafe, MediCompare) | **PASS** | Unit, UI, PGlite RLS & live Playwright suites verified; broken `/app/guide/:id` links and `360px` header overflow fixed and re-tested. |
| **DEVELOPED BY RAFEUL** Brand Credit (Footer, App Footer, About Product Credits, Landing, HTML/JSON-LD, `og-preview.svg`) | **PASS** | Verified via `test:phase10` Check 1 (`DEVELOPED BY RAFEUL` visible on Landing & About). |
| TypeScript (`npm run typecheck`) | **PASS** | 0 errors after final edit. |
| ESLint (`npm run lint`) | **PASS** | 0 errors after final edit. |
| Unit & RLS Integration Tests (`npm test`) | **PASS** | 8/8 test files, **85/85 tests passed** (`65` unit/UI + `20` PGlite RLS & migration tests). |
| Production Build (`npm run build`) | **PASS** | 182 modules transformed (`tsc --noEmit && vite build`). |
| Live Supabase Core & Phase 9 Schema/RLS (`supabase:verify`, `supabase:verify-safe-compare`) | **PASS** | 8/8 general checks + 5/5 active Phase 9 checks passed against `mqcqtycbljbwkiukoswg.supabase.co`. |
| Multi-Viewport Responsiveness (9 sizes `360px`–`1440px`) | **PASS** | 0 horizontal overflow across `360x800`, `375x812`, `390x844`, `430x932`, `768x1024`, `1024x768`, `1280x800`, `1366x768`, `1440x900` (`test:phase10`). |
| SEO, Open Graph, Canonical, `robots.txt`, `sitemap.xml`, Reduced-Motion & Skeletons | **PASS** | All static SEO/PWA assets return HTTP 200; reduced-motion rules verified in CSS. |
| Medical Safety Boundaries (No symptom guide, no diagnosis, no independent dosing, incomplete-data warnings) | **PASS** | Verified across MediGuide, MediScript, MediReminder, MediSafe, MediCompare, and Medical Disclaimer. |
| Product Screenshots & Launch Marketing Assets | **PASS** | 7 screenshots in `docs/screenshots/` + honest copy/storyboard in `LAUNCH_MARKETING_KIT.md`. |

---

## 2. Database, Credentials & Owner Pre-Launch Gates

| Item | Status | Action Required |
| :--- | :---: | :--- |
| Execute Phase 10 Pharmacy Onboarding SQL (`supabase/sql_editor_phase10_pharmacy_onboarding.sql` / migration `0009`) | **REQUIRES USER ACTION** | Run once in Supabase SQL Editor to add `opening_hours`, `license_no`, `verification_note` columns to live `public.pharmacies`. (`PharmacyDashboard` gracefully degrades until run.) |
| Configure Public Support Email (`VITE_CONTACT_EMAIL`) | **REQUIRES USER ACTION** | Set in `.env.local` and Vercel Environment Variables so `/contact` displays your live support inbox instead of `"Pending launch config"`. |
| Configure Translation Upgrade (`VITE_MYMEMORY_EMAIL` or Self-Hosted BanglaT5/NLLB/LibreTranslate) | **REQUIRES USER ACTION** | Currently using anonymous MyMemory fallback (`PASS` live, ~5,000 chars/day limit). Add `VITE_MYMEMORY_EMAIL` (free ~50k chars/day) or deploy self-hosted translation. |
| Supabase Auth Redirect URLs & Custom SMTP | **REQUIRES USER ACTION** | Add final Vercel URL to Supabase *Authentication -> URL Configuration* and configure custom SMTP (Resend/Brevo) before onboarding public users. |
| Admin Role Assignment for Owner (`profiles.role = 'admin'`) | **REQUIRES USER ACTION** | Sign up with owner account on live app and run `update public.profiles set role = 'admin' where id = '<OWNER_UUID>';` in Supabase SQL Editor. |
| Authorize & Import Broader Bangladesh Medicine Catalogue | **REQUIRES USER ACTION** | Currently 16 starter medicines / 6 guides / 3 verified interactions. Expand via Admin CSV import or `scripts/import-medicines.ts` once authorized DGDA/manufacturer exports are supplied. |
| Legal Review of Draft Privacy Policy & Terms of Use | **REQUIRES USER ACTION** | Have Bangladeshi legal counsel review `/privacy`, `/terms`, and `/disclaimer` prior to commercial promotion. |
| Public Vercel Deployment (`vercel --prod`) | **PENDING (Waiting for Owner Approval)** | Do not deploy publicly until owner completes the actions above and approves launch. |
| Optional Dual-User Live Script Probe (`TEST_USER_A_*` / `TEST_USER_B_*`) | **NOT APPLICABLE** (unless test accounts added) | Covered cleanly by PGlite RLS suite (`20/20` tests passing); optionally re-run live with 2 real test logins. |
