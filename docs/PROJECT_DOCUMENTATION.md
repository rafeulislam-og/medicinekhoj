# MedicineKhoj — Technical Project Documentation

**Project:** MedicineKhoj (*Find Medicines. Understand Medicines. Manage Medicines.*)  
**Developer:** RAFEUL (**DEVELOPED BY RAFEUL**)  
**Application Root:** `I:/MedicineKhoj/medicinekhoj`  

---

## 1. Repository & Codebase Structure

```text
medicinekhoj/
├── index.html                        # Entry document + SEO/JSON-LD metadata (Developed by Rafeul)
├── package.json                      # Build, lint, test, live verification & Supabase CLI scripts
├── tailwind.config.js                # Custom healthcare palette (emerald, mint, navy, surface tokens)
├── tsconfig.json                     # Strict TypeScript config (`@/*` -> `src/*`)
├── vercel.json                       # Vercel SPA rewrite rules & security headers
├── vite.config.ts                    # Vite + Vitest (jsdom) configuration
├── .env.example                      # Safe public env template + CLI/Edge documentation
├── .gitignore                        # Excludes .env*, node_modules, dist, logs, .supabase, reports
├── docs/
│   ├── PROJECT_DOCUMENTATION.md      # This architecture & module reference
│   └── screenshots/                  # Verified desktop (1440x900) & mobile (390x844) PNGs
├── public/
│   ├── favicon.svg                   # Capsule brand icon
│   ├── manifest.webmanifest          # PWA manifest
│   ├── og-preview.svg                # OpenGraph share preview graphic
│   ├── robots.txt                    # Crawler policy (excludes private/admin routes)
│   ├── sitemap.xml                   # Public route index
│   ├── sw.js                         # Minimal PWA service worker for notifications & window focus
│   └── templates/                    # DGDA / pharmacy CSV templates & 64-locality BD seed CSV
├── scripts/                          # API probe, live DB verification, migration & CLI import tools
├── src/
│   ├── App.tsx                       # Route tree (public layout vs /app shell & ProtectedRoute)
│   ├── components/                   # Layout, UI primitives, ProtectedRoute, MedicinePicker, MapView
│   ├── lib/                          # Domain modules (supabase, auth, db, ocr, imagePrep, parse, guide, etc.)
│   └── pages/                        # 9 module pages + Landing, Auth, Dashboard, Pharmacy, Admin, Static
├── supabase/
│   ├── config.toml                   # Supabase CLI & Edge Function JWT config (`verify_jwt = false`)
│   ├── functions/medilens-ocr/       # Deno Edge Function proxying OCR.space with OCR_SPACE_API_KEY
│   ├── migrations/                   # Versioned PostgreSQL migrations 0001 through 0010
│   └── sql_editor_*.sql              # Curated idempotent SQL Editor bundles
└── tests/
    ├── unit/                         # Vitest + React Testing Library UI & helper specs
    ├── integration/rls.test.ts       # PGlite in-memory PostgreSQL migration & RLS enforcement suite
    └── e2e/                          # Playwright live browser, OCR, and responsive QA suites
```

---

## 2. Routing & Access Control (`src/App.tsx`)

### Public Routes
- `/` — Editorial landing page (`Landing.tsx`)
- `/auth` — Sign In / Sign Up / Password Recovery / Email Confirmation handler (`Auth.tsx`)
- `/about`, `/faq`, `/contact`, `/privacy`, `/terms`, `/disclaimer` — Informational & support pages (`Static.tsx`)
- `/app` — Workspace hub (`Dashboard.tsx`)
- `/app/lens` — MediLens package scanner (`MediLens.tsx`)
- `/app/find` — MediFind pharmacy locator (`MediFind.tsx`)
- `/app/guide`, `/app/guide/:id` — MediGuide search & clinical monograph detail (`MediGuide.tsx`, `MedicineDetail.tsx`)
- `/app/translate` — MediTranslate leaflet extractor & translator (`MediTranslate.tsx`)
- `/app/safe` — MediSafe interaction & overlap checker (`MediSafe.tsx`)
- `/app/compare` — MediCompare side-by-side comparison (`MediCompare.tsx`)

### Authenticated & Role-Protected Routes (`ProtectedRoute.tsx`)
Unauthenticated visitors are redirected cleanly to `/auth?next=<encoded_path>`:
- **Standard User (`user`, `pharmacy`, `admin`):**
  - `/app/script`, `/app/script/upload`, `/app/script/:id` (`MediScript.tsx`, `PrescriptionDetail.tsx`)
  - `/app/reminders` (`MediReminder.tsx`)
  - `/app/expiry`, `/app/expiry/add`, `/app/expiry/:id` (`MediExpiry.tsx`, `InventoryDetail.tsx`)
  - `/app/translate/:id` (`TranslationDetail.tsx`)
- **Pharmacy / Admin (`roles={['pharmacy', 'admin']}`):** `/app/pharmacy` (`PharmacyDashboard.tsx`)
- **Admin Only (`roles={['admin']}`):** `/app/admin` (`AdminDashboard.tsx`)

---

## 3. Core Subsystems

### A. Hybrid MediLens OCR Pipeline
1. **Browser Image Preparation (`src/lib/imagePrep.ts`):** Decodes uploaded or camera-captured photos (`JPG`, `PNG`, `WEBP` magic-byte verified via `src/lib/files.ts`), applies edge crop, 90-degree rotation, fine tilt straightening (`-15°` to `+15°`), Laplacian blur sharpness calculation (`isBlurry` when `< 38`), contrast stretching, unsharp masking, adaptive local thresholding, and size-capped `cloudBlob` (`<= 900 KB`).
2. **Edge Proxy (`supabase/functions/medilens-ocr/index.ts`):** Reads `Deno.env.get('OCR_SPACE_API_KEY')`, enforces `<= 1 MB`, validates image magic bytes, rate-limits bursts (`25` req / `60s` per client), calls `https://api.ocr.space/parse/image` with a `15,000 ms` `AbortController` timeout (`OCREngine=2` for English, `OCREngine=3` for Bangla or bilingual `auto`), and maps quota (`429`), timeout (`504`), and upstream (`502`/`503`) conditions safely without exposing the secret key.
3. **Browser Fallback (`src/lib/ocr.ts`):** On any cloud failure or offline preference (`mode = 'browser'`), `runPackageOcr()` falls back seamlessly to multi-pass `runTesseractPackageOcr()` (`color-sparse`, `enhanced-block`, `adaptive-binary`, and dedicated `ben` pass).
4. **Matching & Safety (`src/lib/parse.ts`, `src/lib/medicines.ts`):** Normalizes Bangla digits (`০-৯`), repairs OCR character confusables (`N4pa` → `napa`), expands Bangla/synonym aliases, retrieves catalogue candidates without dropping short brand names (`Napa`, `Ace`, `Fexo`), and caps match confidence when OCR quality or blur sharpness is low.

### B. Clinical Monograph & Interaction Resolution (`MediGuide` & `MediSafe`)
- **Monograph Inheritance (`src/lib/guide.ts`):** Resolves direct `medicine_guides` rows first, falls back to same-generic live DB guides (e.g., sibling Paracetamol brands), then to verified public-domain NLM MedlinePlus + WHO EML reference blocks (`src/lib/clinicalReference.ts`), separating `Pregnancy information` and `Breastfeeding information` and tagging unreviewed entries as `Source-listed · Not yet pharmacist-reviewed`.
- **Pairwise & Overlap Checks (`src/lib/safety.ts`):** Queries `drug_interactions` by normalized ingredient pair, checks unlisted user-entered active substances, warns on duplicate active ingredients across brands (e.g., `Napa` + `Ace`), and highlights same-class therapeutic overlaps (dual PPIs or dual second-generation antihistamines).

### C. Community + Verified Pharmacy Discovery (`MediFind`)
- **Verified Directory:** Queries approved (`approved = true`) MedicineKhoj pharmacies and `pharmacy_stock` from Supabase.
- **OpenStreetMap Resilience (`src/lib/overpass.ts`, `src/lib/geocode.ts`):** Uses CORS-friendly Overpass mirrors (`maps.mail.ru`, `overpass-api.de`, `lz4`, `kumi`) with backoff, local caching, 40 m node/way deduplication, and OpenStreetMap Nominatim free-text & bounded pharmacy fallback across Bangladesh's 64 seeded localities.

---

## 4. Database Schema & Migrations (`supabase/migrations/`)

| Migration | Scope |
| :--- | :--- |
| `0001_schema.sql` | Enums (`user_role`, `verification_status`, `interaction_severity`, `evidence_level`), core tables, `handle_new_user()`, `protect_role()`, `is_admin()`, `audit_logs`. |
| `0002_rls.sql` | RLS policies across public, personal (`auth.uid()`), pharmacy owner, and admin tables. |
| `0003_storage.sql` | Private `prescriptions` Storage bucket + `{auth.uid()}/...` object RLS policies. |
| `0004_service_areas.sql` | 64 Bangladesh localities across 36 districts + coordinates. |
| `0005_medicine_search_and_starter.sql` | Search indexes + 16 starter Bangladesh medicines across 13 generics + initial clinical monographs & sources. |
| `0006_mediexpiry_inventory.sql` | `medicine_inventory` table, validation constraints & RLS for MediExpiry. |
| `0007_meditranslate_documents.sql` | `medicine_translations` table, constraints & RLS for MediTranslate. |
| `0008_medisafe_medicompare.sql` | `safety_checks` & `medicine_comparisons` tables, Bangla interaction columns & RLS. |
| `0009_pharmacy_onboarding.sql` | Pharmacy submission fields & owner/admin approval constraints. |
| `0010_clinical_guides_and_interactions.sql` | Persisted all 16/16 `source_listed` clinical monographs (`reviewed_at = NULL`) and 6 additional NLM/DailyMed interaction pairs alongside existing 3 verified pairs. |

---
*DEVELOPED BY RAFEUL*
