# API & Setup Guide

MedicineKhoj runs on free tiers. Nothing here needs a paid plan. If a key is missing the app runs in **demo mode** (data stored in the browser only) so development can continue.

| Service | Purpose | Key needed? | Free limit (check provider for current terms) |
|---|---|---|---|
| Supabase Free | Postgres, Auth, Storage | URL + anon key | 500 MB DB, 1 GB storage, 50k monthly active users; free projects pause after ~1 week of inactivity |
| Tesseract.js | OCR in the browser | No | Unlimited (client-side). Language data (~2–10 MB each for `eng`, `ben`) downloads from a CDN on first use |
| Leaflet + OpenStreetMap tiles | Map | No | OSM public tile servers are for light use — see https://operations.osmfoundation.org/policies/tiles/. Switch to a tile provider before heavy traffic |
| Google Maps **URLs** | Directions deep link | No | Free; opens Google Maps in a new tab. No Google API key is used anywhere |
| MyMemory | EN→BN translation | Optional email | ~5,000 chars/day anonymous; more with `VITE_MYMEMORY_EMAIL` (https://mymemory.translated.net/doc/spec.php) |
| Vercel Hobby | Hosting | Account | Non-commercial use only — a commercial launch needs Vercel Pro or another host |

## 1. Supabase (required for real accounts and shared data)

1. Create a **new** project at https://supabase.com/dashboard (do not reuse the old MedicineKhoj project).
2. **Project Settings → API**: copy *Project URL* and the *anon public* key.
3. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
4. **SQL Editor**: run, in order, `supabase/migrations/0001_schema.sql`, `0002_rls.sql`, `0003_storage.sql`, and `0004_service_areas.sql`.
5. **Authentication → Providers**: keep Email enabled. For launch enable email confirmation and set the Site URL / redirect URLs to your Vercel domain.
6. Register in the app, then promote yourself to admin (SQL Editor): `update profiles set role='admin' where id = (select id from auth.users where email='you@example.com');`
7. Test: `npm run dev`, sign in, open **Admin → Import**.

The **service-role key** is only for `scripts/import-medicines.ts`. Keep it in your shell/`.env.local` (git-ignored) and never put it in a `VITE_` variable.

## 2. Tesseract.js (OCR)
No key. Works offline after the first download. Bangla recognition (`ben`) is noticeably less accurate than English — always let the user correct the text (the UI does).

## 3. Leaflet / OpenStreetMap / Google Maps URLs
No keys. Directions use `https://www.google.com/maps/dir/?api=1&destination=<lat,lng>`. Google paid APIs are **not** used.

## 4. Translation (MyMemory)
No key required. Optionally set `VITE_MYMEMORY_EMAIL` to raise the daily quota. Test quickly:
`curl "https://api.mymemory.translated.net/get?q=Take%20with%20water&langpair=en|bn"`. For higher volume, self-host LibreTranslate (open source) and change `src/lib/translate.ts`.

## 5. Contact email
Set `VITE_CONTACT_EMAIL` (shown on the Contact page).

## Testing the setup
```
npm run typecheck && npm run lint && npm test
npm run build && node tests/e2e/smoke.mjs     # demo-mode browser tests (needs: npx playwright install chromium)
```
Supabase-backed flows (Auth emails, Storage upload, RLS on the hosted project) can only be verified against your real project — see `TEST_REPORT.md` and `LAUNCH_CHECKLIST.md`.
