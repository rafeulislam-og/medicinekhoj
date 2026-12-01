# MEDICINEKHOJ — GITHUB REPOSITORY & PUSH GUIDE

**Project:** MedicineKhoj (*Find Medicines. Understand Medicines. Manage Medicines.*)  
**Developer:** RAFEUL (**DEVELOPED BY RAFEUL**)  
**Target Supabase Project:** `mqcqtycbljbwkiukoswg.supabase.co`  

---

## 1. Local Folder Layout & Correct Repository Root

On disk, your workspace currently has two nested directories (`Git` is not yet initialized in either):

- **Application directory (Recommended Git repo root):** `I:\MedicineKhoj\medicinekhoj\`
  - Contains `package.json`, `vercel.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/`, `public/`, `supabase/`, `tests/`, `.gitignore`, and `.env.example`.
- **Outer container directory:** `I:\MedicineKhoj\`
  - Contains only `medicinekhoj\` plus leftover Vitest/Vite cache folder `I:\MedicineKhoj\node_modules\` (no `package.json` or `.gitignore`).

### Why `I:\MedicineKhoj\medicinekhoj\` Should Be Your Git Root
- `.gitignore` lives directly inside `medicinekhoj/` and ignores `node_modules`, `dist`, `.env`, `.env.*` (while keeping `!.env.example`), `.vercel`, `.supabase`, `supabase/.temp`, `playwright-report`, `test-results`, `*.log` (such as `debug.log`), `coverage`, and `*.tsbuildinfo`.
- Keeps Vercel **Root Directory** clean at default (`./`).
- *(If you intentionally initialize Git in the parent `I:\MedicineKhoj\` folder instead, you MUST delete or ignore `I:\MedicineKhoj\node_modules/` before committing AND set Vercel **Root Directory** to `medicinekhoj`.)*

---

## 2. Pre-Push Secret & File Exclusion Checklist

Before creating the first commit, verify **none** of these secrets or local artifacts will be staged:

| Item | Must Stay Out of Git? | Why / How Protected |
| :--- | :---: | :--- |
| `.env.local` / `.env` | **YES** | Contains local config; excluded by `.gitignore` (`.env` + `.env.*`) |
| `OCR_SPACE_API_KEY` | **YES** | Stored strictly in Supabase Edge Function Secrets (`Deno.env.get("OCR_SPACE_API_KEY")`), **never** in repo files |
| `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | **YES** | CLI-only secret; excluded via `.env.*` and blocked from `VITE_*` by `isForbiddenSecretKey()` |
| `DATABASE_URL` | **YES** | CLI Postgres URI; never placed in Git or Vercel client env |
| `node_modules/`, `dist/`, `*.log`, `.vercel/` | **YES** | Build/cache artifacts excluded by `.gitignore` |
| `.env.example` | Track safely (`!.env.example`) | Placeholder template with zero real keys |
| `supabase/functions/medilens-ocr/index.ts` | Track safely | Reads `OCR_SPACE_API_KEY` from `Deno.env`, contains zero hardcoded keys |

---

## 3. Exact Commands to Initialize Git & Push to GitHub

Run from inside **`I:\MedicineKhoj\medicinekhoj`**:

```powershell
cd I:\MedicineKhoj\medicinekhoj

# 1. Initialize repository on main branch
git init -b main

# 2. Verify ignored files BEFORE staging (ensure .env.local, node_modules, dist, debug.log do NOT appear)
git status --short

# 3. Stage tracked project files and double-check staged list
git add .
git status

# 4. Verify zero secret keys exist in staged diff (must print nothing)
git diff --cached | Select-String -Pattern "sb_secret_|service_role|OCR_SPACE_API_KEY=|sbp_|postgres://"

# 5. Commit and push to your private or public GitHub repository
git commit -m "Prepare MedicineKhoj production release (DEVELOPED BY RAFEUL)"
git remote add origin https://github.com/<YOUR-GITHUB-USERNAME>/medicinekhoj.git
git push -u origin main
```

*(Never force-push `.env.local` or any `git add -f` on `.env*` files.)*

---
*DEVELOPED BY RAFEUL*
