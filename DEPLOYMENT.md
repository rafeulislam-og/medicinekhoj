# Deployment (Vercel + Supabase)

## Prerequisites
- New Supabase project with migrations applied (see `API_SETUP_GUIDE.md`).
- Git repository containing `medicinekhoj/` (secrets are git-ignored: `.env*` except `.env.example`).

## Vercel
1. Import the repo; **Root Directory** = `medicinekhoj`. Framework preset: Vite (build `npm run build`, output `dist`).
2. Environment variables (Production + Preview): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, optional `VITE_MYMEMORY_EMAIL`, `VITE_CONTACT_EMAIL`. **Never** add the service-role key.
3. Deploy. `vercel.json` provides SPA rewrites and security headers.
4. Supabase → Authentication → URL Configuration: Site URL = your Vercel domain; add it to Redirect URLs.
5. Make yourself admin (SQL in `API_SETUP_GUIDE.md`), import data, then approve pharmacies.

## Notes & limits
- **Vercel Hobby is for non-commercial use.** A commercial/promoted launch needs a paid plan or another host.
- **Notifications:** the PWA service worker (`public/sw.js`) enables install + `showNotification`. Reminders fire while the app/tab is open. True background push needs Web Push (VAPID keys + a scheduled Supabase Edge Function) — not built.
- **Supabase Free** projects pause after inactivity and have no automatic backups; upgrade/back up before launch.
- Add a Content-Security-Policy once the final tile/CDN hosts are fixed (Tesseract language data is fetched from jsDelivr; map tiles from `tile.openstreetmap.org`).
- Legal pages are drafts; have them reviewed.
