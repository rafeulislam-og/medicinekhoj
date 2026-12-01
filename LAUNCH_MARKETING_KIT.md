# MedicineKhoj — Brand & Launch Communications Kit

**Brand:** MEDICINEKHOJ  
**Tagline:** Find Medicines. Understand Medicines. Manage Medicines.  
**Credit:** **DEVELOPED BY RAFEUL**  
**Honesty Policy:** No fabricated user counts, fake reviews, unverified clinical claims, or invented partnerships.

---

## 1. Official Launch Announcement

**Introducing MedicineKhoj — Find Medicines. Understand Medicines. Manage Medicines.**  
*Developed by Rafeul*

Today we are preparing the controlled public launch of **MedicineKhoj**, a bilingual (English + বাংলা) healthcare information and personal medicine management platform built for Bangladesh.

MedicineKhoj brings nine focused tools into one calm, privacy-first web and mobile experience:
1. **MediLens:** Camera and package image OCR to help locate matching catalogue medicines.
2. **MediFind:** Location-aware pharmacy discovery across 64 Bangladesh localities (36 districts), separating admin-approved pharmacies from OpenStreetMap community listings.
3. **MediGuide:** Source-attributed medicine profiles distinguishing clearly between source-listed references and pharmacist-reviewed records.
4. **MediScript:** Private digital prescription manager with OCR draft extraction and user confirmation.
5. **MediReminder:** Personal daily and weekday dose scheduling, taken/skipped/missed tracking, and refill alerts.
6. **MediExpiry:** Personal medicine cabinet with calendar expiry tracking, batch numbers, and expiry warnings.
7. **MediTranslate:** Medicine leaflet OCR and PDF extraction with English-to-Bangla translation clearly labeled as machine-generated.
8. **MediSafe:** Duplicate active-ingredient detection and source-backed drug interaction checking with honest incomplete-dataset notices.
9. **MediCompare:** Side-by-side comparison across 14 clinical, formulation, and provenance fields with mobile-friendly cards and export.

MedicineKhoj does **not** diagnose conditions, recommend medicines for symptoms, or generate prescriptions. Always consult a licensed doctor or pharmacist before starting, stopping, or changing any medicine.

---

## 2. Facebook Promotional Copy

Finding trusted medicine details and keeping track of family prescriptions, expiry dates, and daily schedules shouldn't feel overwhelming.

Meet **MedicineKhoj** — built for Bangladesh in English and বাংলা (**Developed by Rafeul**):
- Scan medicine strips or boxes with **MediLens**
- Look up uses, warnings, and cited sources with **MediGuide**
- Spot duplicate ingredients and source-backed interactions with **MediSafe**
- Compare 2–6 products side by side with **MediCompare**
- Keep prescriptions, expiry alerts, and dose schedules private with PostgreSQL Row-Level Security

*Important:* MedicineKhoj is an informational and personal organization tool — not medical advice. Always speak with your doctor or pharmacist.

Tagline: **Find Medicines. Understand Medicines. Manage Medicines.**

---

## 3. LinkedIn Launch Copy

Excited to share **MedicineKhoj** (*Find Medicines. Understand Medicines. Manage Medicines.*) — a bilingual healthcare information and personal medicine management platform engineered for Bangladesh.

When building health-adjacent software, trust comes from restraint and transparency:
- **Zero fabricated clinical data:** Every reference record tracks its source and clearly distinguishes `Source-listed` references from `Pharmacist-reviewed` sign-offs.
- **No black-box diagnosis or AI prescribing:** Symptom checkers and automated dosage suggestions are permanently excluded.
- **Privacy by architecture:** Personal prescriptions, cabinet photos, leaflet translations, safety checks, and comparisons are isolated per user (`auth.uid()`) via PostgreSQL Row Level Security and private storage folders with client-side OCR first.
- **9 integrated modules:** MediLens, MediFind, MediGuide, MediScript, MediReminder, MediExpiry, MediTranslate, MediSafe, and MediCompare — verified across desktop, tablet, and mobile viewports (`360px`–`1440px`).

Built with React, TypeScript, Tailwind CSS, Supabase (PostgreSQL RLS + Auth + Private Storage), Leaflet/OpenStreetMap, pdf.js, and Tesseract.js.

**Developed by Rafeul.**

---

## 4. 90-Second Product Demo Script

- **0:00–0:15 (Hook & Brand):** Open `/` desktop & mobile view. Introduce **MedicineKhoj — Find Medicines. Understand Medicines. Manage Medicines. (Developed by Rafeul)**. Search `"Napa"` directly from the hero bar.
- **0:15–0:30 (MediGuide & MediLens):** Open Napa in **MediGuide** (`docs/screenshots/mediguide-desktop.png`), point out Bangla/English names, active ingredients, clinical sections, `"Source-listed"` badge, and source citation. Briefly show **MediLens** scanner (`docs/screenshots/medilens-desktop.png`).
- **0:30–0:45 (MediSafe & MediCompare):** Navigate to **MediSafe** with `Napa` + `Napa Extra` (`docs/screenshots/medisafe-desktop.png`) showing duplicate `Paracetamol` warning, Bangla explanations, and the explicit incomplete-dataset banner. Click through to **MediCompare** (`docs/screenshots/medicompare-desktop.png`) showing 14 rows, difference highlights, honest `"Not available"` cells, and the interchangeability caution.
- **0:45–1:05 (MediFind):** Switch to **MediFind** (`docs/screenshots/medifind-desktop.png`), filter a Bangladesh district/locality, and show the interactive Leaflet map separating MedicineKhoj-verified listings from OpenStreetMap community results.
- **1:05–1:20 (Private Management Tools):** Highlight **MediScript**, **MediReminder**, **MediExpiry**, and **MediTranslate**, noting user confirmation requirements and private Row-Level Security storage.
- **1:20–1:30 (Closing & Disclaimer):** Return to the About Product Credits card (**DEVELOPED BY RAFEUL**) and medical safety reminder: consult a licensed pharmacist or doctor.

---

## 5. Short Promotional Video Storyboard (45 Seconds)

| Scene | Time | Visual / Screen | On-Screen Text & Narration |
| :---: | :---: | :--- | :--- |
| 1 | 0:00–0:08 | Smooth reveal of `landing-desktop.png` transitioning to `landing-mobile.png` | **MEDICINEKHOJ** — *Find Medicines. Understand Medicines. Manage Medicines.* |
| 2 | 0:08–0:18 | `medilens-desktop.png` -> `mediguide-desktop.png` toggle EN/বাংলা | Scan packages with **MediLens**. Read source-cited medicine facts in English & বাংলা. |
| 3 | 0:18–0:28 | `medisafe-desktop.png` -> `medicompare-desktop.png` mobile stacked view | Catch duplicate active ingredients with **MediSafe**. Compare formulations honestly with **MediCompare**. |
| 4 | 0:28–0:37 | `medifind-desktop.png` map + quick cuts of Scripts, Reminders & Expiry alerts | Find nearby pharmacies. Keep prescriptions, reminders, and expiry alerts private in your own account. |
| 5 | 0:37–0:45 | Deep Emerald closing card with `og-preview.svg` | **MEDICINEKHOJ — DEVELOPED BY RAFEUL.** *Information only — consult a pharmacist or doctor.* |
