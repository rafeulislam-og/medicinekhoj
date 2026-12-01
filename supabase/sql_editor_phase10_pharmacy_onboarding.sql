-- MedicineKhoj: Phase 10 Pharmacy Onboarding Migration (0009)
-- Target project: mqcqtycbljbwkiukoswg
-- Safe & idempotent: paste entire contents into Supabase SQL Editor (ensure NO partial text is selected) and Run.

BEGIN;

alter table public.pharmacies
  add column if not exists opening_hours text,
  add column if not exists license_no text,
  add column if not exists verification_note text,
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists pharmacies_touch on public.pharmacies;
create trigger pharmacies_touch
  before update on public.pharmacies
  for each row execute function public.touch_updated_at();

insert into public.schema_migrations (version, filename)
values ('0009', '0009_pharmacy_onboarding.sql')
on conflict (version) do nothing;

notify pgrst, 'reload schema';

COMMIT;
