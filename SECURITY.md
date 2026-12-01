# Security

| Area | Implementation | Verified by |
|---|---|---|
| Authorization | Postgres RLS on every table; roles `user`/`pharmacy`/`admin` in `profiles` | `tests/integration/rls.test.ts` (real Postgres via PGlite, real migrations) |
| Role escalation | Sign-up can only yield `user` or `pharmacy`; `protect_role` trigger blocks non-admin role changes; admin granted via SQL | RLS tests |
| Personal data | `prescriptions`, schedules, logs, inventory, translations, comparisons: owner-only policies | RLS tests |
| Prescription files | Private bucket, path `<uid>/<uuid>.<ext>`, storage policies by folder, 10 MB + MIME allow-list, signed URLs (2 min) | DB `check` on path tested; **storage policies need testing on real Supabase** |
| Upload validation | Size, extension-independent magic-byte check (JPEG/PNG/WebP/PDF) | Unit tests; e2e spoofed file rejected |
| Reference data integrity | `verified` requires `source_id` (DB constraint); interactions require a source; UI only reports `verified` interactions | RLS/constraint tests, unit tests |
| Pharmacy listings | Hidden until admin approves; owners cannot self-approve; stock editable only by owner | RLS tests |
| Audit | Triggers write `audit_logs` (ids/actions only, no medical text); no client insert policy; admin read-only | RLS tests |
| Secrets | Only anon key in the client; service-role key only in local scripts; `.env*` git-ignored | Manual review |
| Headers | `vercel.json`: nosniff, frame deny, referrer policy, permissions policy | Config |
| Demo mode | Active **only** when Supabase isn't configured; stores plaintext in `localStorage` and has no real auth — never deploy production without Supabase env vars | Documented |

## Known gaps / to do before launch
- Add CSP header; add rate limiting / CAPTCHA on sign-up (Supabase Auth settings).
- Test storage policies and email confirmation on the real project.
- Admin write operations rely on RLS (no extra server layer).
- Pen-test and legal/privacy review (Bangladesh data-protection requirements).
