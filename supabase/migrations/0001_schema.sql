-- MedicineKhoj schema (greenfield). Run on a NEW Supabase project only.
-- gen_random_uuid() is built in (PostgreSQL 13+).

-- ---- Enums (idempotent) ----
do $$ begin
  create type user_role as enum ('user', 'pharmacy', 'admin');
exception when duplicate_object then null;
end;
$$;

do $$ begin
  create type verification_status as enum ('unverified', 'source_listed', 'verified');
exception when duplicate_object then null;
end;
$$;

do $$ begin
  create type stock_status as enum ('in_stock', 'low_stock', 'out_of_stock');
exception when duplicate_object then null;
end;
$$;

do $$ begin
  create type reminder_status as enum ('pending', 'taken', 'skipped', 'missed');
exception when duplicate_object then null;
end;
$$;

do $$ begin
  create type interaction_severity as enum ('minor', 'moderate', 'major', 'contraindicated');
exception when duplicate_object then null;
end;
$$;

-- ---- Profiles ----
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  phone text,
  role user_role not null default 'user',
  language text not null default 'en' check (language in ('en', 'bn')),
  created_at timestamptz not null default now()
);

-- ---- Reference data ----
create table if not exists public.medicine_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  url text,
  licence_note text,
  retrieved_at date,
  created_at timestamptz not null default now(),
  unique nulls not distinct (name, url)
);

create table if not exists public.medicines (
  id uuid primary key default gen_random_uuid(),
  brand_name text not null check (length(trim(brand_name)) > 0),
  generic_name text not null check (length(trim(generic_name)) > 0),
  normalized_brand text not null,
  normalized_generic text not null,
  strength text not null default '',
  dosage_form text not null default '',
  manufacturer text not null default '',
  price_bdt numeric(12, 2) check (price_bdt is null or price_bdt >= 0),
  dgda_reg_no text,
  source_id uuid references public.medicine_sources (id) on delete set null,
  source_ref text,
  verification verification_status not null default 'unverified',
  verified_by uuid references public.profiles (id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint verified_needs_source check (verification <> 'verified' or source_id is not null),
  unique (normalized_brand, strength, dosage_form, manufacturer)
);
create index if not exists medicines_brand_idx on public.medicines (normalized_brand);
create index if not exists medicines_generic_idx on public.medicines (normalized_generic);

create table if not exists public.medicine_ingredients (
  id uuid primary key default gen_random_uuid(),
  medicine_id uuid not null references public.medicines (id) on delete cascade,
  ingredient_name text not null,
  normalized_name text not null,
  strength text not null default '',
  unique (medicine_id, normalized_name)
);
create index if not exists medicine_ingredients_name_idx on public.medicine_ingredients (normalized_name);

create table if not exists public.medicine_guides (
  id uuid primary key default gen_random_uuid(),
  medicine_id uuid not null unique references public.medicines (id) on delete cascade,
  uses text,
  mechanism text,
  benefits text,
  side_effects text,
  warnings text,
  contraindications text,
  pregnancy_info text,
  storage text,
  source_id uuid references public.medicine_sources (id) on delete set null,
  verification verification_status not null default 'unverified',
  updated_at timestamptz not null default now(),
  constraint guide_verified_needs_source check (verification <> 'verified' or source_id is not null)
);

create table if not exists public.drug_interactions (
  id uuid primary key default gen_random_uuid(),
  ingredient_a text not null,
  ingredient_b text not null,
  severity interaction_severity not null,
  description text not null,
  source_id uuid not null references public.medicine_sources (id),
  source_ref text,
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  check (ingredient_a < ingredient_b),
  unique (ingredient_a, ingredient_b)
);

create table if not exists public.service_areas (
  id uuid primary key default gen_random_uuid(),
  district text not null,
  locality text not null,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  unique (district, locality)
);

-- ---- Pharmacies ----
create table if not exists public.pharmacies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  phone text,
  address text not null,
  area_id uuid references public.service_areas (id) on delete set null,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  approved boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists pharmacies_owner_idx on public.pharmacies (owner_id);
create index if not exists pharmacies_area_idx on public.pharmacies (area_id);

create table if not exists public.pharmacy_stock (
  id uuid primary key default gen_random_uuid(),
  pharmacy_id uuid not null references public.pharmacies (id) on delete cascade,
  medicine_id uuid not null references public.medicines (id) on delete cascade,
  status stock_status not null default 'in_stock',
  price_bdt numeric(12, 2) check (price_bdt is null or price_bdt >= 0),
  updated_at timestamptz not null default now(),
  unique (pharmacy_id, medicine_id)
);
create index if not exists pharmacy_stock_medicine_idx on public.pharmacy_stock (medicine_id);

-- ---- User-owned records ----
create table if not exists public.prescriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  doctor_name text,
  prescribed_on date,
  file_path text,
  ocr_text text,
  notes text,
  created_at timestamptz not null default now(),
  check (file_path is null or file_path like user_id::text || '/%')
);
create index if not exists prescriptions_user_idx on public.prescriptions (user_id, created_at desc);

create table if not exists public.prescription_items (
  id uuid primary key default gen_random_uuid(),
  prescription_id uuid not null references public.prescriptions (id) on delete cascade,
  medicine_text text not null,
  medicine_id uuid references public.medicines (id) on delete set null,
  note text
);
create index if not exists prescription_items_rx_idx on public.prescription_items (prescription_id);

create table if not exists public.user_medicines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  medicine_id uuid references public.medicines (id) on delete set null,
  custom_name text,
  created_at timestamptz not null default now(),
  check (medicine_id is not null or length(trim(coalesce(custom_name, ''))) > 0)
);
create index if not exists user_medicines_user_idx on public.user_medicines (user_id);

create table if not exists public.medicine_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  user_medicine_id uuid references public.user_medicines (id) on delete cascade,
  label text not null,
  dose_note text,
  times text[] not null check (cardinality(times) > 0),
  days_of_week int[] not null default '{0,1,2,3,4,5,6}',
  start_date date not null default current_date,
  end_date date,
  refill_on date,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
create index if not exists medicine_schedules_user_idx on public.medicine_schedules (user_id);

create table if not exists public.reminder_logs (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.medicine_schedules (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  scheduled_for timestamptz not null,
  status reminder_status not null default 'pending',
  acted_at timestamptz,
  unique (schedule_id, scheduled_for)
);
create index if not exists reminder_logs_user_idx on public.reminder_logs (user_id, scheduled_for desc);

create table if not exists public.medicine_inventory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  user_medicine_id uuid not null references public.user_medicines (id) on delete cascade,
  batch_no text,
  expiry_date date not null,
  quantity int not null default 0 check (quantity >= 0),
  unit text not null default 'pcs',
  created_at timestamptz not null default now()
);
create index if not exists medicine_inventory_user_idx on public.medicine_inventory (user_id, expiry_date);

create table if not exists public.medicine_translations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  source_text text not null,
  translated_text text not null,
  source_lang text not null default 'en',
  target_lang text not null default 'bn',
  engine text not null default 'mymemory',
  created_at timestamptz not null default now()
);
create index if not exists medicine_translations_user_idx on public.medicine_translations (user_id, created_at desc);

create table if not exists public.medicine_comparisons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  medicine_ids uuid[] not null check (cardinality(medicine_ids) between 2 and 6),
  created_at timestamptz not null default now()
);

-- ---- Admin / audit ----
create table if not exists public.import_runs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles (id) on delete set null,
  source_id uuid references public.medicine_sources (id) on delete set null,
  filename text,
  total_rows int not null default 0,
  inserted_rows int not null default 0,
  skipped_rows int not null default 0,
  errors jsonb not null default '[]',
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  user_id uuid,
  action text not null,
  table_name text not null,
  record_id text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_idx on public.audit_logs (created_at desc);

-- ---- Functions & triggers ----
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.is_pharmacy_owner(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pharmacies where id = p_id and owner_id = auth.uid());
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r user_role := 'user';
begin
  if new.raw_user_meta_data ->> 'role' = 'pharmacy' then
    r := 'pharmacy';
  end if;
  insert into public.profiles (id, full_name, role)
  values (new.id, new.raw_user_meta_data ->> 'full_name', r)
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function public.protect_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role then
    if auth.uid() is not null and not public.is_admin() then
      raise exception 'only admins can change roles';
    end if;
    insert into public.audit_logs (user_id, action, table_name, record_id, details)
    values (auth.uid(), 'role_change', 'profiles', new.id::text, jsonb_build_object('from', old.role, 'to', new.role));
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_role on public.profiles;
create trigger profiles_protect_role before update on public.profiles for each row execute function public.protect_role();

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rid text;
begin
  rid := coalesce((to_jsonb(new) ->> 'id'), (to_jsonb(old) ->> 'id'));
  insert into public.audit_logs (user_id, action, table_name, record_id)
  values (auth.uid(), lower(tg_op), tg_table_name, rid);
  return coalesce(new, old);
end;
$$;

drop trigger if exists audit_prescriptions on public.prescriptions;
create trigger audit_prescriptions after insert or delete on public.prescriptions for each row execute function public.audit_row();

drop trigger if exists audit_medicines on public.medicines;
create trigger audit_medicines after insert or update or delete on public.medicines for each row execute function public.audit_row();

drop trigger if exists audit_interactions on public.drug_interactions;
create trigger audit_interactions after insert or update or delete on public.drug_interactions for each row execute function public.audit_row();

drop trigger if exists audit_pharmacies on public.pharmacies;
create trigger audit_pharmacies after update or delete on public.pharmacies for each row execute function public.audit_row();

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists medicines_touch on public.medicines;
create trigger medicines_touch before update on public.medicines for each row execute function public.touch_updated_at();

drop trigger if exists stock_touch on public.pharmacy_stock;
create trigger stock_touch before update on public.pharmacy_stock for each row execute function public.touch_updated_at();

drop trigger if exists guides_touch on public.medicine_guides;
create trigger guides_touch before update on public.medicine_guides for each row execute function public.touch_updated_at();

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Table privileges for Supabase API roles (RLS still applies).
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
