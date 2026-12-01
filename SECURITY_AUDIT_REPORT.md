# MedicineKhoj — Security & Privacy Audit Report (Phase 10)

**Auditor Role:** Phase 10 Final Security Review  
**Target Live Backend:** `mqcqtycbljbwkiukoswg.supabase.co`  
**Audit Date:** 2026-12-01

---

## 1. Automated & Live Security Verification Summary

| Control / Surface | Verification Method | Result | Evidence |
| :--- | :--- | :---: | :--- |
| **RLS Enabled on All Public Tables** | `tests/integration/rls.test.ts` (PGlite) | **PASS** | `select tablename from pg_tables where schemaname='public' and not rowsecurity` returned `0` unprotected tables across all 21 tables (`0001`–`0009`). |
| **Live Anonymous Isolation (`anon` role)** | `npm run supabase:verify` + `supabase:verify-safe-compare` | **PASS** | 13 private/admin tables (`profiles`, `prescriptions`, `prescription_items`, `user_medicines`, `medicine_schedules`, `reminder_logs`, `medicine_inventory`, `medicine_translations`, `safety_checks`, `medicine_comparisons`, `import_runs`, `audit_logs`, `schema_migrations`) returned `0` rows to anonymous API key; 9 anonymous write probes rejected. |
| **Two-User Cross-Tenant Isolation (User A vs User B)** | `tests/integration/rls.test.ts` (20/20 passed) | **PASS (PGlite) / SKIP (Live env)** | Real SQL migrations verify User B sees `0` rows and cannot insert/update/delete User A records in `prescriptions`, `prescription_items`, `user_medicines`, `medicine_schedules`, `reminder_logs`, `medicine_inventory`, `medicine_translations`, `safety_checks`, `medicine_comparisons`, or private Storage buckets. Live 2-account probe was skipped because `TEST_USER_A_*` / `TEST_USER_B_*` credentials are not stored in `.env.local` (no synthetic accounts were created). |
| **Private Storage Folder Isolation** | `supabase:verify` + `supabase:verify-translate` + `supabase:verify-expiry` + `rls.test.ts` | **PASS** | `prescriptions`, `medicine_photos`, `leaflet_documents` are `public = false` (`10 MB` limit, strict MIME allow-list, owner-prefix DB check constraints `like user_id::text || '/%'`). Anonymous uploads, `createSignedUrl`, and public object URLs denied (`HTTP 400`). |
| **Role Escalation Protection (`profiles.role`)** | `0001_schema.sql` `protect_role()` + `rls.test.ts` | **PASS** | Self-signup as `admin` downgraded to `user`; non-admins cannot update `role` (trigger raises exception) and role changes log to `audit_logs`. |
| **Pharmacy Self-Approval Prevention** | `0002_rls.sql` (`pharm_insert`, `pharm_update`) + `0009` PGlite test | **PASS** | Pharmacy owners (`role='pharmacy'`) can submit `approved = false` and update opening hours/license/evidence, but `approved = true` throws an RLS violation unless `is_admin()`. Unapproved pharmacies remain invisible to `anon` and normal users. |
| **Frontend Secret Exposure Check** | Inspection of `.env.example`, `.env.local`, `src/lib/supabase.ts` | **PASS** | `isForbiddenSecretKey()` blocks `service_role` / `sb_secret_*` keys from browser usage. Built `dist/` bundle contains only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. |
| **Magic-Byte File Upload Validation** | `src/lib/files.ts` + `tests/unit/lib.test.ts` | **PASS** | Sniffs JPEG/PNG/WebP/PDF file signatures before OCR or Storage upload; rejects spoofed extensions and oversized files (`>10MB`). |
| **HTTP Security Headers** | `vercel.json` | **PASS** | Sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(self), geolocation=(self), microphone=()`. |

---

## 2. How to Run Live Two-User Auth Check (Optional Owner Action)

To execute the optional live authenticated User A vs User B probes against `mqcqtycbljbwkiukoswg.supabase.co` without modifying code:
1. Create two confirmed standard user accounts via `/auth` in MedicineKhoj.
2. Temporarily export `TEST_USER_A_EMAIL`, `TEST_USER_A_PASSWORD`, `TEST_USER_B_EMAIL`, `TEST_USER_B_PASSWORD` in your terminal session (never commit credentials).
3. Run:
   ```bash
   npm --prefix medicinekhoj run supabase:verify-expiry
   npm --prefix medicinekhoj run supabase:verify-translate
   npm --prefix medicinekhoj run supabase:verify-safe-compare
   ```
   All 3 scripts automatically detect those environment variables and execute live cross-user read/write isolation probes cleanly.
