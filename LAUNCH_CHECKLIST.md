# Launch Checklist

Do **not** launch until every box is ticked.

## Data (blocking)
- [ ] Written permission / licence terms for medicine data from DGDA/DGHS (see `DATA_SOURCES.md`)
- [ ] Medicine catalogue imported with cited source; spot-check ≥ 50 records against the source
- [ ] Service areas (64 localities / 36 districts) imported from the previous dataset and re-validated
- [ ] Clinical guides / interactions entered only from cited sources, reviewed by a qualified pharmacist or doctor
- [ ] First real pharmacies registered and approved (no fake listings)

## Infrastructure
- [ ] New Supabase project; migrations 0001–0003 applied; backups/plan decided
- [ ] Email confirmation + SMTP configured; Site/Redirect URLs set
- [ ] Admin account promoted by SQL; no other admins
- [ ] Storage policies tested with two real users (user A cannot read user B's file)
- [ ] RLS re-tested on the hosted project (repeat `tests/integration/rls.test.ts` scenarios by hand)
- [ ] Vercel env vars set; commercial-use plan chosen; custom domain + HTTPS
- [ ] CSP header added; rate limiting / CAPTCHA on sign-up

## Quality
- [ ] `npm run typecheck && npm run lint && npm test && npm run build` green
- [ ] `node tests/e2e/smoke.mjs` green; manual test on real Android + iOS phones (camera capture, notifications, PWA install)
- [ ] OCR tried on ≥ 20 real Bangladeshi packages/prescriptions; accuracy limits documented to users
- [ ] Bangla UI copy reviewed by a native speaker (key UI strings translated; some pages still English)

## Legal
- [ ] Privacy Policy, Terms and Medical Disclaimer reviewed by a lawyer
- [ ] Contact email configured (`VITE_CONTACT_EMAIL`)
