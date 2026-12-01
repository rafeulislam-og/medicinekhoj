<div align="center">

<img src="public/favicon.svg" alt="MedicineKhoj logo" width="64" height="64" />

# MedicineKhoj

**Find Medicines. Understand Medicines. Manage Medicines.**

A Bangladesh-focused healthcare technology platform that helps users discover medicines, understand clinical reference information, scan medicine packaging, locate pharmacies, manage prescriptions, organize medicine schedules, track expiry dates, translate medicine leaflets, check known medicine interactions, and compare medicine information.

[![Developed by Rafeul](https://img.shields.io/badge/DEVELOPED%20BY-RAFEUL-0b5d45?style=for-the-badge)](docs/PROJECT_DOCUMENTATION.md)
[![Modules](https://img.shields.io/badge/Modules-9%20Integrated-12a174?style=for-the-badge)](#the-nine-modules)
[![Bilingual](https://img.shields.io/badge/Language-English%20%2B%20%E0%A6%AC%E0%A6%BE%E0%A6%82%E0%A6%B2%E0%A6%BE-073d2e?style=for-the-badge)](#the-nine-modules)
[![RLS Security](https://img.shields.io/badge/Security-PostgreSQL%20RLS-0e1b2e?style=for-the-badge)](#database-and-security)

[![React](https://img.shields.io/badge/React-19-20232A?logo=react&logoColor=61DAFB)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![Vite](https://img.shields.io/badge/Vite-Production%20SPA-646CFF?logo=vite&logoColor=white)](vite.config.ts)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-3.x-06B6D4?logo=tailwindcss&logoColor=white)](tailwind.config.js)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Auth%20%2B%20Edge-3ECF8E?logo=supabase&logoColor=white)](supabase/config.toml)
[![Playwright](https://img.shields.io/badge/Playwright-E2E%20Verified-2EAD33?logo=playwright&logoColor=white)](tests/e2e/critical-repair-live.mjs)
[![Vitest](https://img.shields.io/badge/Vitest-101%2F101%20Passing-6E9F18?logo=vitest&logoColor=white)](tests/unit/lib.test.ts)

</div>

---

## Table of Contents

- [Overview & Core Principles](#overview--core-principles)
- [Screenshots — Current UI](#screenshots--current-ui)
- [The Nine Modules](#the-nine-modules)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Installation Guide](#installation-guide)
- [Supabase & OCR.space Edge Function Setup](#supabase--ocrspace-edge-function-setup)
- [Environment Variables & API Security](#environment-variables--api-security)
- [Database and Security](#database-and-security)
- [Testing](#testing)
- [Deployment](#deployment)
- [Documentation Index](#documentation-index)
- [Medical Safety Disclaimer](#medical-safety-disclaimer)
- [Developer Credit](#developer-credit)

---

## Overview & Core Principles

MedicineKhoj is built specifically around Bangladesh medicine names, strengths, manufacturers, bilingual English/বাংলা terminology, and `Asia/Dhaka` scheduling while maintaining strict patient safety and data integrity boundaries:

- **Source Attribution First:** Public medicine entries and clinical monographs clearly differentiate **`source_listed`** references (DGDA, NLM MedlinePlus, WHO EML) from individually pharmacist-reviewed records (`verified`).
- **No Fabricated Data:** Public listings never fabricate fake pharmacies, fake stock counts, or unverified clinical claims.
- **Hybrid Server + Offline OCR:** MediLens routes package scans through a Supabase Edge Function (`medilens-ocr`) backed by OCR.space Engine 2/3 (`OCR_SPACE_API_KEY` stored exclusively on Supabase servers) and automatically falls back to client-side **Tesseract.js** on timeouts, quota limits, or offline usage.
- **Strict Row Level Security (RLS):** Personal prescriptions, reminders, home cabinet expiry entries, saved translations, and safety checks are isolated per authenticated user via PostgreSQL RLS and private Storage policies.

---

## Screenshots — Current UI

All screenshots below were captured directly from the running production preview (`vite preview`) connected to the live MedicineKhoj Supabase backend across desktop (`1440×900`) and mobile (`390×844`) viewports.

> **Theme & Auth Scope Notes:**
> - MedicineKhoj uses a unified luminous healthcare **light theme** (a dark theme is not implemented, so dark-mode screenshots are intentionally omitted).
> - **Protected authenticated pages** — **MediScript** (`/app/script`), **MediReminder** (`/app/reminders`), **MediExpiry** (`/app/expiry`), and **Admin Dashboard** (`/app/admin`) — require an active authenticated user or promoted admin Supabase session and redirect unauthenticated browsers to `/auth?next=...`. Because personal/admin account credentials are excluded from repository files, live screenshots of those 4 protected screens are not included here; their behavior and RLS isolation are verified through the unit, PGlite RLS, and Launch QA test suites.

### Public Platform & Discovery Workflows

| Page | Desktop (`1440×900`) | Mobile (`390×844`) |
| :--- | :---: | :---: |
| **1. Homepage** (`/`) | <img src="docs/screenshots/landing-desktop.png" alt="Homepage desktop" width="520" /> | <img src="docs/screenshots/landing-mobile.png" alt="Homepage mobile" width="170" /> |
| **2. Medicine Search** (`/app/guide`) | <img src="docs/screenshots/medicine-search-desktop.png" alt="Medicine Search desktop" width="520" /> | <img src="docs/screenshots/medicine-search-mobile.png" alt="Medicine Search mobile" width="170" /> |
| **3. MediGuide — Medicine Details** (`/app/guide/:id`) | <img src="docs/screenshots/mediguide-desktop.png" alt="MediGuide Details desktop" width="520" /> | <img src="docs/screenshots/mediguide-mobile.png" alt="MediGuide Details mobile" width="170" /> |
| **4. MediLens — OCR Scanner** (`/app/lens`) | <img src="docs/screenshots/medilens-desktop.png" alt="MediLens desktop" width="520" /> | <img src="docs/screenshots/medilens-mobile.png" alt="MediLens mobile" width="170" /> |
| **5. MediFind — Pharmacy Locator** (`/app/find`) | <img src="docs/screenshots/medifind-desktop.png" alt="MediFind desktop" width="520" /> | <img src="docs/screenshots/medifind-mobile.png" alt="MediFind mobile" width="170" /> |
| **9. MediTranslate — Leaflet Translator** (`/app/translate`) | <img src="docs/screenshots/meditranslate-desktop.png" alt="MediTranslate desktop" width="520" /> | <img src="docs/screenshots/meditranslate-mobile.png" alt="MediTranslate mobile" width="170" /> |
| **10. MediSafe — Interaction Checker** (`/app/safe`) | <img src="docs/screenshots/medisafe-desktop.png" alt="MediSafe desktop" width="520" /> | <img src="docs/screenshots/medisafe-mobile.png" alt="MediSafe mobile" width="170" /> |
| **11. MediCompare — Medicine Comparison** (`/app/compare`) | <img src="docs/screenshots/medicompare-desktop.png" alt="MediCompare desktop" width="520" /> | <img src="docs/screenshots/medicompare-mobile.png" alt="MediCompare mobile" width="170" /> |

<details>
<summary><strong>Authenticated & Role-Protected Routes (Not Captured Without Live Credentials)</strong></summary>

| # | Screen | Route | Protection | Verified Functionality |
| :---: | :--- | :--- | :--- | :--- |
| 6 | **MediScript — Prescription Manager** | `/app/script` | Authenticated `user` (`ProtectedRoute`) | Private Supabase Storage uploads (`prescriptions` bucket), OCR draft parsing, confirmation checkbox, searchable history. |
| 7 | **MediReminder — Medicine Schedule** | `/app/reminders` | Authenticated `user` (`ProtectedRoute`) | `Asia/Dhaka` daily/weekday schedules, `Taken`/`Skipped`/`Missed` logs, refill alerts, PWA notification trigger. |
| 8 | **MediExpiry — Medicine Expiry Manager** | `/app/expiry` | Authenticated `user` (`ProtectedRoute`) | Home cabinet inventory, calendar-date validation, quantity tracking, photo expiry OCR, status filters. |
| 12 | **Admin Dashboard** | `/app/admin` | Role `admin` (`ProtectedRoute`) | Catalogue CSV import (`import_runs`), pharmacy verification queue, clinical pharmacist review sign-offs (`reviewed_at`, `reviewed_by`). |

</details>

---

## The Nine Modules

| Module | Route | Access | Implemented Capabilities |
| :--- | :--- | :--- | :--- |
| **MediLens** | `/app/lens` | Public | Camera capture & image upload (`JPG`/`PNG`/`WEBP`, magic-byte checked), client-side rotation/tilt straighten/crop/contrast & Laplacian blur detection, `< 900 KB` compression, **OCR.space Engine 2/3** via Supabase Edge Function `medilens-ocr`, automatic multi-pass **Tesseract.js** fallback on errors/quotas/timeouts, OCR confusable repair (`N4pa` → `napa`) + Bangla alias expansion, editable OCR box, and live Supabase catalogue matching. |
| **MediFind** | `/app/find` | Public | Pharmacy discovery across **64 seeded Bangladesh localities (36 districts)** with Division/District/Area filters, free-text geocoding (OpenStreetMap Nominatim), browser GPS lookup, Leaflet map markers distinguishing **Verified MedicineKhoj pharmacies** vs **Unverified OpenStreetMap community listings** (Overpass multi-mirror failover + 40 m deduplication), verified stock search, and Google Maps directions deep links. |
| **MediGuide** | `/app/guide` | Public | Bilingual English/বাংলা search (brand, generic, strength, manufacturer, dosage form) across live Supabase catalogue records with expandable structured clinical sections (uses, mechanism, benefits, common & serious adverse effects, contraindications, precautions, drug interactions, separated Pregnancy & Breastfeeding blocks, storage), generic-level DB + NLM/WHO fallback resolution, and explicit verification provenance. |
| **MediScript** | `/app/script` | Authenticated | Private storage upload (`JPG`/`PNG`/`WEBP`/`PDF`) to user-scoped folder `{uid}/...` in the private `prescriptions` bucket, client-side Tesseract.js / PDF text extraction (`pdfjs-dist`), editable parsed medicine & dosage draft requiring user confirmation before save, and filterable prescription history. |
| **MediReminder** | `/app/reminders` | Authenticated | Medication schedule management in `Asia/Dhaka` timezone (`daily` or selected weekdays), dose logging (`taken`, `skipped`, `missed`), refill threshold alerts, and browser/PWA local notifications (`public/sw.js`). |
| **MediExpiry** | `/app/expiry` | Authenticated | Personal home medicine cabinet tracker supporting MediLens prefill (`/app/expiry/add?medicine=:id`), batch/lot tracking, strict calendar-date validation, package expiry date OCR (`runOcr`), low-stock & near-expiry status filters, and cabinet item deletion/editing. |
| **MediTranslate** | `/app/translate` | Public (`/app/translate`), Auth for saved history (`/app/translate/:id`) | Medicine leaflet image/PDF OCR (`tesseract.js` + `pdfjs-dist`), structured leaflet section parsing, OCR uncertainty highlighting, medical glossary detection, live EN↔BN translation via configurable provider (MyMemory default / LibreTranslate / self-hosted), integrity audit checks, `.txt` export, and private authenticated translation history. |
| **MediSafe** | `/app/safe` | Public | Multi-medicine & unlisted-ingredient selection, pairwise `drug_interactions` lookup with EN/BN descriptions, `confirmed` vs `potential` evidence distinction, duplicate active ingredient alerts, same-class therapeutic overlap warnings (e.g., dual PPIs / dual 2nd-gen antihistamines), and authenticated safety check history. |
| **MediCompare** | `/app/compare` | Public | Side-by-side comparison of 2–6 selected medicines across formulation, generic equivalence, manufacturer, verified price range (`BDT`), clinical monograph sections, and source attribution. |

---

## Technology Stack

Verified directly against [`package.json`](package.json), [`src/`](src/), and [`supabase/`](supabase/):

- **Frontend Core:** React 19, TypeScript (strict), React Router DOM, Vite 8
- **Styling & Typography:** Tailwind CSS 3 (`Fraunces Variable`, `Plus Jakarta Sans Variable`, `Noto Sans Bengali`)
- **Backend & Persistence:** `@supabase/supabase-js`, PostgreSQL, Supabase Auth, Supabase Private Storage (`prescriptions` bucket), Supabase Edge Functions (Deno runtime)
- **OCR & Document Processing:** OCR.space API (proxied exclusively via `medilens-ocr` Edge Function), `tesseract.js` (browser multi-pass fallback & offline OCR), `pdfjs-dist` (client PDF rendering/text extraction)
- **Mapping & Geocoding:** `leaflet`, `react-leaflet`, OpenStreetMap tiles, Overpass API (CORS-safe mirror failover), OpenStreetMap Nominatim API
- **Translation:** MyMemory REST API (plus configurable LibreTranslate / self-hosted endpoint support in `src/lib/translate.ts`)
- **Testing & Local DB:** Vitest, Testing Library (`@testing-library/react`), `jsdom`, Playwright (`chromium`), `@electric-sql/pglite` (in-process PostgreSQL RLS test harness)

---

## System Architecture

```mermaid
flowchart LR
  User["User (Desktop & Mobile Browser)"] --> UI["React + TypeScript + Vite SPA<br/>(Tailwind CSS · React Router · Leaflet)"]

  UI -->|"Auth Session / RLS Queries"| Auth["Supabase Authentication<br/>(Email Signup, Reset, JWT/Publishable)"]
  Auth --> DB["Supabase PostgreSQL<br/>(21 Tables · RLS · protect_role · audit_logs)"]
  UI -->|"Private Uploads (MediScript)"| Storage["Supabase Private Storage<br/>(prescriptions bucket · UID folder RLS)"]

  UI -->|"POST /functions/v1/medilens-ocr<br/>(<= 900 KB JPG/PNG/WEBP)"| Edge["Supabase Edge Function<br/>(medilens-ocr · Deno.env OCR_SPACE_API_KEY)"]
  Edge -->|"Engine 2 / Engine 3 + 15s Timeout"| OCRSpace["OCR.space API"]
  UI -.->|"Quota / Timeout / Offline Fallback"| Tesseract["Browser Tesseract.js + pdfjs-dist"]

  UI -->|"Pharmacy Search & Geocode"| Maps["OSM Overpass Mirrors & Nominatim<br/>(+ OSM Map Tiles)"]
  UI -->|"EN <-> BN Leaflet Text"| Translate["MyMemory / Configured Translation API"]
```

---

## Installation Guide

Use the application directory **`I:/MedicineKhoj/medicinekhoj`** as your project working root:

### Prerequisites

- **Node.js** `20+` or `22+` LTS (with `npm`)
- A **Supabase project** with migrations `0001`–`0010` applied (for live database mode)
- Optional: **Playwright Chromium** (`npx playwright install chromium`) for browser E2E suites

### Setup & Commands

```bash
# 1. Clone repository and enter the application directory
git clone <YOUR-GITHUB-REPO-URL>
cd medicinekhoj

# 2. Install dependencies
npm install

# 3. Create local environment file from template and fill your public Supabase values
cp .env.example .env.local

# 4. Start local Vite development server
npm run dev

# 5. Typecheck, lint, test, and build production bundle
npm run typecheck
npm run lint
npm test
npm run build
npm run preview
```

<details>
<summary><strong>All Scripts from <code>package.json</code></strong></summary>

| Script | Purpose |
| :--- | :--- |
| `npm run dev` | Starts Vite development server |
| `npm run build` | Runs `tsc --noEmit && vite build` to output `dist/` |
| `npm run preview` | Serves production `dist/` locally |
| `npm run typecheck` | Strict TypeScript check (`tsc --noEmit`) |
| `npm run lint` | ESLint check across the repository |
| `npm test` | Runs all unit & PGlite RLS integration tests (`vitest run`) |
| `npm run test:unit` | Runs Vitest unit tests (`tests/unit`) |
| `npm run test:integration` | Runs PGlite PostgreSQL schema & RLS tests (`tests/integration`) |
| `npm run verify:apis` | Probes live Supabase, MyMemory, Overpass, DGHS endpoints & static PWA assets |
| `npm run supabase:verify` | Verifies all 21 live Supabase tables, RLS, Storage, and Auth |
| `npm run test:phase10` | Playwright launch QA (branding, 9 modules, 9 viewports, protected routes) |

</details>

---

## Supabase & OCR.space Edge Function Setup

1. Apply database migrations [`supabase/migrations/0001_schema.sql`](supabase/migrations/0001_schema.sql) through [`0010_clinical_guides_and_interactions.sql`](supabase/migrations/0010_clinical_guides_and_interactions.sql) in order (or use `npm run supabase:migrate` with server-side `DATABASE_URL`).
2. Save your OCR.space key strictly as a **Supabase Edge Function Secret** named `OCR_SPACE_API_KEY`.
3. Deploy [`supabase/functions/medilens-ocr/index.ts`](supabase/functions/medilens-ocr/index.ts) as function **`medilens-ocr`** with **Verify JWT with legacy secret = OFF** (`verify_jwt = false` in [`supabase/config.toml`](supabase/config.toml)) so anonymous and authenticated `/app/lens` users can call it:
   ```bash
   npx supabase login
   npx supabase functions deploy medilens-ocr --project-ref <YOUR-PROJECT-REF> --no-verify-jwt
   ```
4. Full setup & troubleshooting details are documented in [MEDILENS_OCRSPACE_SETUP.md](MEDILENS_OCRSPACE_SETUP.md).

---

## Environment Variables & API Security

All client-bundled variables must come from public `VITE_*` configuration (see [`.env.example`](.env.example)). Server and CLI credentials must **never** be committed to Git or prefixed with `VITE_`:

| Variable | Scope | Secret? | Purpose |
| :--- | :--- | :---: | :--- |
| `VITE_SUPABASE_URL` | Frontend public (`VITE_*`) | No | Supabase project HTTPS URL (`https://<ref>.supabase.co`) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Frontend public (`VITE_*`) | No | Supabase publishable (`sb_publishable_...`) or legacy anon key |
| `VITE_CONTACT_EMAIL` | Frontend public (`VITE_*`) | No | Public support inbox displayed on `/contact` |
| `VITE_TRANSLATE_PROVIDER` | Frontend public (`VITE_*`) | No | `mymemory` (default), `libretranslate`, `self_hosted`, or `none` |
| `VITE_MYMEMORY_EMAIL` | Frontend public (`VITE_*`) | No | Optional email param boosting MyMemory free tier quota |
| `VITE_LIBRETRANSLATE_URL` / `VITE_SELF_HOSTED_TRANSLATE_URL` | Frontend optional (`VITE_*`) | No | Optional custom translation server endpoints |
| `OCR_SPACE_API_KEY` | **Supabase Edge Secret ONLY** | **YES** | Read strictly via `Deno.env.get("OCR_SPACE_API_KEY")` inside `medilens-ocr`; **never** a `VITE_*` variable |
| `DATABASE_URL` | **Local CLI ONLY** | **YES** | Used only by `npm run supabase:migrate` |
| `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | **Local CLI ONLY** | **YES** | Used only by `scripts/import-medicines.ts` (blocked in `src/` by [`isForbiddenSecretKey`](src/lib/supabase.ts)) |

---

## Database and Security

MedicineKhoj runs on Supabase PostgreSQL with versioned migrations `0001` through `0010`:

- **Migrations `0001`–`0010`:** Core normalized medicine/pharmacy schema (`0001`), row-level security policies (`0002`), private Storage policies (`0003`), 64 Bangladesh `service_areas` across 36 districts (`0004`), starter catalogue & search helpers (`0005`), MediExpiry inventory (`0006`), MediTranslate history (`0007`), MediSafe & MediCompare tables (`0008`), pharmacy onboarding workflow (`0009`), and clinical monographs + interaction pairs (`0010`).
- **Row Level Security (RLS):** Enabled on all 21 public tables. Personal records (`prescriptions`, `prescription_items`, `user_medicines`, `medicine_schedules`, `reminder_logs`, `medicine_inventory`, `medicine_translations`, `safety_checks`, `medicine_comparisons`) restrict reads/writes strictly to `auth.uid() = user_id`.
- **Role-Based Access & `protect_role()`:** Roles (`user`, `pharmacy`, `admin`) live in `public.profiles`. A `BEFORE UPDATE` trigger (`profiles_protect_role` → `public.protect_role()`) blocks any non-admin client from modifying `role` and automatically writes `role_change` entries into `public.audit_logs`.
- **Private Storage:** The `prescriptions` bucket is private (`public = false`) with storage RLS restricting file reads/uploads/deletes strictly to `{auth.uid()}/...`.
- **Audit Logging & Pharmacy Verification:** `audit_logs` has no client `INSERT` policy (`SECURITY DEFINER` triggers only); newly registered pharmacies require `approved = false` until reviewed by an authenticated `admin`.

---

## Testing

The following checks were executed and observed passing against the codebase and live Supabase target (`mqcqtycbljbwkiukoswg.supabase.co`):

| Check | Command | Latest Observed Result |
| :--- | :--- | :--- |
| TypeScript | `npm run typecheck` | **PASS** (`0` errors) |
| ESLint | `npm run lint` | **PASS** (`0` errors, `0` warnings) |
| Unit & PGlite RLS Integration | `npm test` | **PASS** (`10` files, `101 / 101` tests, including `21` PGlite migration/RLS checks & `6` Edge OCR fallback tests) |
| Production Build | `npm run build` | **PASS** (`184` modules compiled to `dist/`) |
| Live Supabase & Storage Audit | `npm run supabase:verify` | **PASS** (`21/21` tables, `64` service areas, `13` RLS tables, private Storage & Auth HTTP `200`) |
| Live MediLens Edge OCR E2E | `node tests/e2e/medilens-ocrspace-live.mjs` | **PASS** (`11 / 11` checks: health check, EN+BN Napa/Ace/Seclo/Alatrol, blurry/manual edit, `429`/`504`/`502` Tesseract fallback, `0` direct `ocr.space` requests) |
| Live Launch QA & Responsiveness | `npm run test:phase10` | **PASS** (`4 / 4` checks across 9 modules, 9 viewports `360px`–`1440px`, protected routes) |
| Live Clinical & Map Resilience E2E | `node tests/e2e/critical-repair-live.mjs` | **PASS** (`6 / 6` checks across MediGuide, MediSafe, MediLens, MediFind real OSM + failover/timeout recovery) |

---

## Deployment

Production deployment guides tailored to this project layout are included:

- [GitHub Repository & Push Guide](GITHUB_DEPLOYMENT_GUIDE.md)
- [Vercel Production Deployment Guide](VERCEL_DEPLOYMENT_GUIDE.md)
- [Final Pre-Deployment Audit Report](FINAL_PREDEPLOYMENT_REPORT.md)

---

## Documentation Index

- [Project Architecture & Technical Documentation](docs/PROJECT_DOCUMENTATION.md)
- [MediLens OCR.space Setup Guide](MEDILENS_OCRSPACE_SETUP.md) & [MediLens Live Verification Report](MEDILENS_OCRSPACE_LIVE_REPORT.md)
- [API Setup Guide](API_SETUP_GUIDE.md) & [API Credential Checklist](API_CREDENTIAL_CHECKLIST.md)
- [Data Sources](DATA_SOURCES.md) & [Phase 11 Clinical Live Report](PHASE11_LIVE_REPORT.md)
- [Security Documentation](SECURITY.md) & [Security Audit Report](SECURITY_AUDIT_REPORT.md)

---

## Medical Safety Disclaimer

> **MedicineKhoj provides medicine catalogue and cited clinical reference information. It does not replace professional medical advice, diagnosis or prescriptions. OCR does not independently confirm medicine identity. Users should consult a qualified healthcare professional before changing medicines.**

- **`source_listed` vs. `verified` (Pharmacist-reviewed):** Clinical monographs and interaction records imported from public references (DGDA, U.S. NLM MedlinePlus, WHO Essential Medicines List) are labeled **`source_listed`** (`Not yet pharmacist-reviewed`) until individually reviewed and signed off by an authorized administrator/pharmacist (`reviewed_at`, `reviewed_by`). Machine-translated leaflet output in MediTranslate is always marked `Machine-generated · Not pharmacist-reviewed`.

---

## Developer Credit

**Developed by Rafeul** (`DEVELOPED BY RAFEUL`)

MedicineKhoj is an independently developed healthcare technology project created to improve clear, source-attributed access to medicine information and personal medication organization in Bangladesh.
