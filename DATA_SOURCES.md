# Data Sources

**Rule:** no medicine, interaction or clinical text ships with this repository. Everything is imported with a cited source and labelled `unverified`, `source_listed` or `verified`.

## Status labels
| Label | Meaning | Who can set it |
|---|---|---|
| `unverified` | Imported or typed; nobody has checked it against a source | Import default |
| `source_listed` | Copied from a cited official list | Admin chooses at import |
| `verified` | An admin reviewed the record against the cited source | Admin, per record; DB constraint requires `source_id` |

## Official starting points (investigated 30 Nov 2026)
| Source | What we found | Status |
|---|---|---|
| DGDA / DGHS FHIR — https://fhir.dghs.gov.bd/ | Publishes the BD-Core FHIR IG (`StructureDefinition/bd-medication`, `CodeSystem/dgda-drug-registry` with `{DAR-number}--{trade-name-slug}` slugs & ICD-11 ingredient mappings, and `CodeSystem/bd-dose-form`). Upstream `/metadata` and `/core/*.json` returned **502** when probed on 2026-12-01. | Schema aligned (`dgda_reg_no`, `source_ref`, `icd11_code`, `dosage_form`); no automated scraping used. |
| OCL terminology server — https://tr.ocl.dghs.gov.bd/ | Root and `/api/fhir/metadata` returned **502** when tested. | Unconfirmed. Re-test; ask DGHS for access/terms. |
| DGDA registered-drug lists (https://dgda.gov.bd) | Published as web pages/PDFs. Licence/redistribution terms not confirmed. | Needs manual export → CSV, with permission. |

**Action for the owner:** contact DGDA/DGHS (the FHIR site's contact details) to ask (1) whether a bulk or API export of registered medicines is permitted, (2) redistribution/licence terms, (3) whether prices may be shown. Until answered, import only data you are entitled to use.

## Import pipeline
1. Admin → Import → add a **Source** (name, URL, licence note) → choose label → upload CSV (`public/templates/medicines_template.csv`).
2. Validation (`src/lib/csvImport.ts`): required names, strength format (`500 mg`, `500 mg + 65 mg`, `5 mg/5 ml`), numeric price, brand/generic normalisation (lower-case, dosage-word stripping, Bangla digits), ingredient parsing, duplicate detection on `(brand, strength, form, manufacturer)` within the file and against the DB.
3. Preview → import in batches → `import_runs` row + downloadable **error report CSV**.
4. CLI alternative: `npx tsx scripts/import-medicines.ts file.csv --source "DGDA list 2025" --level source_listed [--dry-run]`.
5. Clinical guides and interactions are entered by admins from cited sources only (Admin → Catalogue / Interactions).

## Other data
| Data | Source | Notes |
|---|---|---|
| Service areas (64 localities / 36 districts) | Revalidated Bangladesh geographic reference (`supabase/migrations/0004_service_areas.sql`, `public/templates/service_areas_64_bd.csv`, `src/lib/serviceAreasSeed.ts`). | All 64 coordinates verified within Bangladesh (`20.7–26.6° N, 88.0–92.7° E`). Additional CSVs can be imported via Admin → Areas. |
| Pharmacies | Registered by owners or imported via `public/templates/pharmacies_template.csv` as Pending, approved by admin | Zero fake pharmacies are seeded. |
| Map tiles | © OpenStreetMap contributors (ODbL) | Attribution is displayed on the map. |
| Translation | MyMemory machine translation | Always labelled as machine translation. |
