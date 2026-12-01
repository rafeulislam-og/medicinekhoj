-- MedicineKhoj: Phase 9 MediSafe + MediCompare Migration (0008)
-- Target project: mqcqtycbljbwkiukoswg
-- Safe & idempotent: paste entire contents into Supabase SQL Editor (ensure NO partial text is selected) and Run.

BEGIN;

-- 1. Enrich drug_interactions with Bangla explanation, evidence distinction, and review metadata
alter table public.drug_interactions
  add column if not exists description_bn text,
  add column if not exists evidence_level text not null default 'confirmed',
  add column if not exists reviewed_at date,
  add column if not exists reviewed_by text;

do $$
begin
  alter table public.drug_interactions
    add constraint drug_interactions_evidence_level_check
    check (evidence_level in ('confirmed', 'potential', 'incomplete'));
exception
  when duplicate_object then null;
end $$;

-- Backfill Bangla explanations only for existing verified NLM reference rows (keeps reviewed_at NULL = source-listed)
update public.drug_interactions
set description_bn = U&'\098f\0995\09b8\09be\09a5\09c7 \09ac\09cd\09af\09ac\09b9\09be\09b0 \0995\09b0\09b2\09c7 \09b8\09bf\09ae\09ad\09be\09b8\09cd\099f\09cd\09af\09be\099f\09bf\09a8\09c7\09b0 \09ae\09be\09a4\09cd\09b0\09be \09ac\09c7\09a1\09bc\09c7 \09af\09c7\09a4\09c7 \09aa\09be\09b0\09c7; \09a8\09bf\09b0\09be\09aa\09a6 \09ae\09be\09a4\09cd\09b0\09be \0993 \09ac\09cd\09af\09ac\09b9\09be\09b0\09c7\09b0 \099c\09a8\09cd\09af \099a\09bf\0995\09bf\09ce\09b8\0995\09c7\09b0 \09aa\09b0\09be\09ae\09b0\09cd\09b6 \09a8\09bf\09a8\0964'
where ingredient_a = 'amlodipine'
  and ingredient_b = 'simvastatin'
  and verified = true
  and description_bn is null;

update public.drug_interactions
set description_bn = U&'\098f\0995\09b8\09be\09a5\09c7 \09ac\09cd\09af\09ac\09b9\09be\09b0 \0995\09b0\09b2\09c7 \09b0\0995\09cd\09a4\09aa\09be\09a4\09c7\09b0 \099d\09c1\0981\0995\09bf \09ac\09be\09a1\09bc\09a4\09c7 \09aa\09be\09b0\09c7; \09a8\09bf\09ac\09bf\09a1\09bc \09aa\09b0\09cd\09af\09ac\09c7\0995\09cd\09b7\09a3 \0993 \099a\09bf\0995\09bf\09ce\09b8\0995\09c7\09b0 \09aa\09b0\09be\09ae\09b0\09cd\09b6 \09aa\09cd\09b0\09af\09bc\09cb\099c\09a8\0964'
where ingredient_a = 'azithromycin'
  and ingredient_b = 'warfarin'
  and verified = true
  and description_bn is null;

update public.drug_interactions
set description_bn = U&'\09b8\09bf\09aa\09cd\09b0\09cb\09ab\09cd\09b2\0995\09cd\09b8\09be\09b8\09bf\09a8 \09b6\09b0\09c0\09b0\09c7 \0995\09cd\09af\09be\09ab\09c7\0987\09a8\09c7\09b0 \09aa\09cd\09b0\09ad\09be\09ac \09ac\09be\09a1\09bc\09be\09a4\09c7 \0993 \09a6\09c0\09b0\09cd\0998\09be\09af\09bc\09bf\09a4 \0995\09b0\09a4\09c7 \09aa\09be\09b0\09c7\0964'
where ingredient_a = 'caffeine'
  and ingredient_b = 'ciprofloxacin'
  and verified = true
  and description_bn is null;

-- 2. Optional release_mechanism on medicines for structured MediCompare differentiation
alter table public.medicines
  add column if not exists release_mechanism text;

-- 3. Private per-user MediSafe safety check history
create table if not exists public.safety_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text,
  medicine_ids uuid[] not null default '{}',
  unknown_medicines text[] not null default '{}',
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists safety_checks_user_created_idx
  on public.safety_checks (user_id, created_at desc);

alter table public.safety_checks enable row level security;

drop policy if exists own_all on public.safety_checks;
create policy own_all on public.safety_checks
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop trigger if exists audit_safety_checks on public.safety_checks;
create trigger audit_safety_checks
  after insert or update or delete on public.safety_checks
  for each row execute function public.audit_row();

grant select on public.safety_checks to anon;
grant select, insert, update, delete on public.safety_checks to authenticated;

-- 4. Optional comparison title and audit trigger on medicine_comparisons
alter table public.medicine_comparisons
  add column if not exists title text;

drop trigger if exists audit_medicine_comparisons on public.medicine_comparisons;
create trigger audit_medicine_comparisons
  after insert or update or delete on public.medicine_comparisons
  for each row execute function public.audit_row();

insert into public.schema_migrations (version, filename)
values ('0008', '0008_medisafe_medicompare.sql')
on conflict (version) do nothing;

notify pgrst, 'reload schema';

COMMIT;
