-- MedicineKhoj: Phase 10 additive pharmacy onboarding & verification metadata (idempotent, 7-bit ASCII)
-- Preserves all existing pharmacies records and existing RLS policies untouched.

alter table public.pharmacies
  add column if not exists opening_hours text,
  add column if not exists license_no text,
  add column if not exists verification_note text,
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists pharmacies_touch on public.pharmacies;
create trigger pharmacies_touch
  before update on public.pharmacies
  for each row execute function public.touch_updated_at();
