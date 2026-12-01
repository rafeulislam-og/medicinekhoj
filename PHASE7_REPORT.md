# Phase 7 Verification Report — MediExpiry (Personal Medicine Expiry Manager)

**Project:** MedicineKhoj (`i:\MedicineKhoj\medicinekhoj`) — *Find Medicines. Understand Medicines. Manage Medicines.* (Developed by Rafeul)  
**Target Supabase Project:** `https://mqcqtycbljbwkiukoswg.supabase.co`  
**Date:** 2026-12-01  

---

## 1. Executive Summary

Phase 7 implements **MediExpiry**, a personal medicine cabinet and expiry manager integrated with **MediLens**, **MediGuide**, **Authentication**, and the **notification system**, backed by a non-destructive versioned migration (`0006_mediexpiry_inventory.sql`) and private photo Storage bucket (`medicine_photos`).

All automated checks (`typecheck`, `lint`, **`69/69`** Vitest unit/UI/RLS tests across `6` test files, `vite build`), **`8/8`** live Supabase checks (`supabase:verify`), and **`5/5`** live Chromium E2E checks (`test:phase7`) passed cleanly after the final edit.

---

## 2. Features & Architecture Implemented

### Personal Medicine Cabinet & MediLens Integration
- **MediLens Handoff** ([MediLens.tsx](file:///i:/MedicineKhoj/medicinekhoj/src/pages/MediLens.tsx)): Candidate matches include an `Add to cabinet` button linking directly to `/app/expiry/add?medicine=<medicine_id>`.
- **MediExpiry Views** ([MediExpiry.tsx](file:///i:/MedicineKhoj/medicinekhoj/src/pages/MediExpiry.tsx), [App.tsx](file:///i:/MedicineKhoj/medicinekhoj/src/App.tsx)):
  - **My Medicine Cabinet** (`/app/expiry`): Search by brand, generic, batch, storage location, or notes; filter by status (`all`, `valid`, `expiring`, `expired`); sort (`nearest`, `latest`, `name`); `Show archived` toggle; quick `−`/`+` quantity controls; `Archive`/`Restore`; `Delete`.
  - **Expiring Soon** (`?tab=expiring`) & **Expired Medicines** (`?tab=expired`): Dedicated filtered tabs showing live counts based on the user's configurable warning threshold (`7`, `14`, `30`, `60`, or `90` days).
  - **Expiry Calendar** (`?tab=calendar`): Groups active cabinet entries chronologically by `YYYY-MM` with month-level counts and clickable item links.
  - **Add Medicine** (`/app/expiry/add`): Prefills from MediLens (`?medicine=<id>`), `MedicinePicker`, or manual Brand / Generic / Strength / Dosage form fields; includes batch number, expiry date, quantity, unit, storage location, optional purchase date, notes, and optional package photo upload + Tesseract.js OCR (`Read Expiry & Batch (OCR)`).
- **Medicine Inventory Details** ([InventoryDetail.tsx](file:///i:/MedicineKhoj/medicinekhoj/src/pages/InventoryDetail.tsx), `/app/expiry/:id`):
  - Displays expiry status pill, batch, expiry date, quantity, storage location, purchase date, dosage form, notes, MediGuide link (when mapped), signed `120s` private package photo preview, inline edit form (with calendar date & integer validation), `Archive`/`Restore`, and `Delete`.

### Calendar-Date Expiry, OCR Safety & Notifications
- **Pure Calendar-Date Math & Timezone Alignment** ([expiry.ts](file:///i:/MedicineKhoj/medicinekhoj/src/lib/expiry.ts)):
  - `isValidCalendarDate` rejects impossible dates (such as `2026-02-30` or `2026-02-29` in non-leap years) before submission.
  - `calendarDaysBetween` and `expiryStatusInTimeZone` anchor `today` to the user's configured IANA timezone (**`Asia/Dhaka`** by default) and compare pure `YYYY-MM-DD` calendar dates via `Date.UTC` — preventing UTC midnight date shifts.
  - `extractExpiryAndBatch` reads printed `EXP` / `Expiry` / `Batch` / `Lot` tokens conservatively; returns `null` if unreadable (never assumes a date) and **requires an explicit user confirmation checkbox** before saving OCR-extracted expiry dates or batch numbers.
- **Notification Integration & Deduplication** ([notifications.ts](file:///i:/MedicineKhoj/medicinekhoj/src/lib/notifications.ts)):
  - Configurable `expiryThresholdDays` and `expiryAlerts` saved per user (`mk:notif-prefs:<uid>`).
  - `dispatchExpiryAlertsOnce` fires at most one browser/PWA summary alert per user/day/counts, handling denied or unsupported permissions cleanly without errors.
  - **Honest scope disclosure in UI**: Active browser tab or installed PWA is required for client-side Web Notifications; reliable closed-app background delivery requires Web Push VAPID + server-side scheduling.

### Database & Private Storage Security
- **Migration `0006_mediexpiry_inventory.sql`** ([0006_mediexpiry_inventory.sql](file:///i:/MedicineKhoj/medicinekhoj/supabase/migrations/0006_mediexpiry_inventory.sql)):
  - Non-destructively extends `public.medicine_inventory` with `brand_name`, `generic_name`, `strength`, `dosage_form`, `storage_location`, `purchase_date`, `notes`, `image_path`, `archived`, `archived_at`, and `updated_at`.
  - Adds check constraint `medicine_inventory_image_owner` (`image_path is null or image_path like user_id::text || '/%'`), index `medicine_inventory_user_active_idx`, `touch_updated_at()` trigger, and `audit_row()` trigger (`audit_logs`).
  - Creates private Storage bucket `medicine_photos` (`public = false`, `10 MB`, `JPEG`/`PNG`/`WebP`) with owner-only folder RLS policies (`medphoto_select_own`, `medphoto_insert_own`, `medphoto_delete_own`), wrapped in standalone [sql_editor_phase7_mediexpiry.sql](file:///i:/MedicineKhoj/medicinekhoj/supabase/sql_editor_phase7_mediexpiry.sql) and rebuilt into [sql_editor_all_in_one.sql](file:///i:/MedicineKhoj/medicinekhoj/supabase/sql_editor_all_in_one.sql).

---

## 3. Actual Verification Results

### Unit, UI & PostgreSQL RLS Test Suite (`npm --prefix medicinekhoj test` — `6/6` Files, `69/69` Passed)
| Test File | Tests | Verified Scope |
|---|---:|---|
| [lib.test.ts](file:///i:/MedicineKhoj/medicinekhoj/tests/unit/lib.test.ts) | 37 | Calendar-date validation (`2024-02-29` vs `2026-02-30`), `Asia/Dhaka` vs `America/New_York` expiry evaluation without UTC shifts, custom thresholds (`7` vs `30` days), OCR `Batch` / `EXP` parsing vs unreadable `null`, nearest-expiry sort & archive filtering, monthly grouping, and daily notification deduplication |
| [phase7-ui.test.tsx](file:///i:/MedicineKhoj/medicinekhoj/tests/unit/phase7-ui.test.tsx) | 3 | MediLens `?medicine=m-napa` prefill, invalid date rejection (`2026-02-30`), valid save with storage location & quantity, OCR unreadable honesty + mandatory confirmation checkbox gate, search, quantity `+`, threshold persistence, and `Expiry Calendar` tab |
| [rls.test.ts](file:///i:/MedicineKhoj/medicinekhoj/tests/integration/rls.test.ts) | 16 | Real PGlite execution of `sql_editor_all_in_one.sql` (migrations `0001`–`0006` idempotently), **User A vs. User B** isolation on `medicine_inventory`, cross-user `image_path` rejection, private `medicine_photos` bucket RLS (`public = false`, `10 MB`), `audit_logs` trigger recording + all Phase 1–6 RLS checks |
| [auth-ui.test.tsx](file:///i:/MedicineKhoj/medicinekhoj/tests/unit/auth-ui.test.tsx), [mediguide-ui.test.tsx](file:///i:/MedicineKhoj/medicinekhoj/tests/unit/mediguide-ui.test.tsx), [phase6-ui.test.tsx](file:///i:/MedicineKhoj/medicinekhoj/tests/unit/phase6-ui.test.tsx) | 13 | Regression pass across Auth, MediGuide, MediScript, and MediReminder |

### Live Supabase & Browser Verification (`supabase:verify` & `test:phase7`)
| Command / Check | Result | Observed Details |
|---|---|---|
| `npm --prefix medicinekhoj run supabase:bundle` | PASS | Generated `49,405` ASCII bytes combining migrations `0001`–`0006` |
| `npm --prefix medicinekhoj run typecheck` | PASS | `tsc --noEmit` exited `0` (`0` errors) |
| `npm --prefix medicinekhoj run lint` | PASS | `eslint .` exited `0` (`0` errors, `0` warnings) |
| `npm --prefix medicinekhoj run build` | PASS | `tsc --noEmit && vite build`: `178` modules built cleanly in `2.74s` |
| `npm --prefix medicinekhoj run supabase:verify` | PASS (`8/8`) | Verified `mqcqtycbljbwkiukoswg.supabase.co`: `20/20` tables, RLS blocks anon reads/writes on `12` private/admin tables, `prescriptions` bucket private, Auth healthy |
| `npm --prefix medicinekhoj run test:phase7` #1 | PASS (`180 ms`) | `/app/expiry`, `/app/expiry/add`, and `/app/expiry/:id` redirected unauthenticated users to `/auth` |
| `npm --prefix medicinekhoj run test:phase7` #2 | PASS (`380 ms`) | Live `medicine_inventory` returned `0` anon rows and rejected anon `INSERT` |
| `npm --prefix medicinekhoj run test:phase7` #3 | PASS (`5787 ms`) | MediLens live OCR on Napa 500 mg generated `Add to cabinet` handoff link `/app/expiry/add?medicine=1fd89453-2312-402a-a98c-daf119ae6000` |
| `npm --prefix medicinekhoj run test:phase7` #4 & #5 | PASS (`1108 ms`) | Zero horizontal overflow & `0` controls `<44 px` at `360×844`, `390×844`, `768×844`, `1440×844`; `0` runtime `pageerror` exceptions |

---

## 4. Operational Action Required & Honest Limitations

1. **Apply Migration `0006` in Live Supabase SQL Editor:** Because local `.env.local` intentionally uses only the `sb_publishable_*` client key (Option B), paste and run [sql_editor_phase7_mediexpiry.sql](file:///i:/MedicineKhoj/medicinekhoj/supabase/sql_editor_phase7_mediexpiry.sql) in the Supabase SQL Editor for `mqcqtycbljbwkiukoswg` so the live `medicine_inventory` table receives the Phase 7 columns (`brand_name`, `generic_name`, `strength`, `dosage_form`, `storage_location`, `purchase_date`, `notes`, `image_path`, `archived`, `archived_at`, `updated_at`) and the private `medicine_photos` Storage bucket is created.
2. **Client-Side Notification Scope:** Browser/PWA expiry notifications are evaluated and fired client-side when the user opens MediExpiry (with daily deduplication and active-tab requirement). Closed-app push notifications are not active without Web Push VAPID keys + a backend cron function.
3. **Live Authenticated Cabinet & Photo Upload E2E:** User A vs. User B isolation and `medicine_photos` folder isolation were verified locally against real PostgreSQL RLS policies (`rls.test.ts`), and live unauthenticated protections passed (`test:phase7`), while authenticated live-browser photo uploads depend on executing `sql_editor_phase7_mediexpiry.sql` and signing in with real test credentials.
4. **Remaining Modules:** Phase 8+ modules (`MediTranslate`, `MediSafe`, `MediCompare`) and full DGDA / pharmacy onboarding remain outside Phase 7 scope.
