-- MedicineKhoj: Complete Transactional Setup (Migrations 0001-0009)
-- Target project: mqcqtycbljbwkiukoswg
-- IMPORTANT: In Supabase SQL Editor, click inside the editor AFTER pasting so NO partial text
-- is highlighted (otherwise Supabase runs only the selected lines instead of the whole file).

BEGIN;

create table if not exists public.schema_migrations (
  version text primary key,
  filename text not null,
  applied_at timestamptz not null default now()
);

-- ======================================================
-- 0001_schema.sql
-- ======================================================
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

-- ======================================================
-- 0002_rls.sql
-- ======================================================
-- Row Level Security. Deny by default; policies below grant the minimum.
alter table public.profiles enable row level security;
alter table public.medicine_sources enable row level security;
alter table public.medicines enable row level security;
alter table public.medicine_ingredients enable row level security;
alter table public.medicine_guides enable row level security;
alter table public.drug_interactions enable row level security;
alter table public.service_areas enable row level security;
alter table public.pharmacies enable row level security;
alter table public.pharmacy_stock enable row level security;
alter table public.prescriptions enable row level security;
alter table public.prescription_items enable row level security;
alter table public.user_medicines enable row level security;
alter table public.medicine_schedules enable row level security;
alter table public.reminder_logs enable row level security;
alter table public.medicine_inventory enable row level security;
alter table public.medicine_translations enable row level security;
alter table public.medicine_comparisons enable row level security;
alter table public.import_runs enable row level security;
alter table public.audit_logs enable row level security;

-- profiles: own row (+ admin read). Role changes are blocked by trigger for non-admins.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select using (id = auth.uid() or public.is_admin());

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

-- Public reference data: readable by everyone, writable by admins only.
drop policy if exists ref_read on public.medicine_sources;
create policy ref_read on public.medicine_sources for select using (true);
drop policy if exists ref_write on public.medicine_sources;
create policy ref_write on public.medicine_sources for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists ref_read on public.medicines;
create policy ref_read on public.medicines for select using (true);
drop policy if exists ref_write on public.medicines;
create policy ref_write on public.medicines for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists ref_read on public.medicine_ingredients;
create policy ref_read on public.medicine_ingredients for select using (true);
drop policy if exists ref_write on public.medicine_ingredients;
create policy ref_write on public.medicine_ingredients for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists ref_read on public.medicine_guides;
create policy ref_read on public.medicine_guides for select using (true);
drop policy if exists ref_write on public.medicine_guides;
create policy ref_write on public.medicine_guides for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists ref_read on public.drug_interactions;
create policy ref_read on public.drug_interactions for select using (true);
drop policy if exists ref_write on public.drug_interactions;
create policy ref_write on public.drug_interactions for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists ref_read on public.service_areas;
create policy ref_read on public.service_areas for select using (true);
drop policy if exists ref_write on public.service_areas;
create policy ref_write on public.service_areas for all using (public.is_admin()) with check (public.is_admin());

-- pharmacies: public sees approved; owner manages own; admin all.
drop policy if exists pharm_select on public.pharmacies;
create policy pharm_select on public.pharmacies for select using (approved or owner_id = auth.uid() or public.is_admin());

drop policy if exists pharm_insert on public.pharmacies;
create policy pharm_insert on public.pharmacies for insert with check (
  owner_id = auth.uid() and approved = false
  and exists (select 1 from public.profiles where id = auth.uid() and role in ('pharmacy', 'admin')));

drop policy if exists pharm_update on public.pharmacies;
create policy pharm_update on public.pharmacies for update
  using (owner_id = auth.uid() or public.is_admin())
  with check (
    public.is_admin()
    or (owner_id = auth.uid() and approved = false)
    or (owner_id = auth.uid() and approved = (select p.approved from public.pharmacies p where p.id = pharmacies.id))
  );

drop policy if exists pharm_delete on public.pharmacies;
create policy pharm_delete on public.pharmacies for delete using (owner_id = auth.uid() or public.is_admin());

drop policy if exists stock_select on public.pharmacy_stock;
create policy stock_select on public.pharmacy_stock for select using (
  exists (select 1 from public.pharmacies p where p.id = pharmacy_id and (p.approved or p.owner_id = auth.uid())) or public.is_admin());

drop policy if exists stock_write on public.pharmacy_stock;
create policy stock_write on public.pharmacy_stock for all using (public.is_pharmacy_owner(pharmacy_id) or public.is_admin())
  with check (public.is_pharmacy_owner(pharmacy_id) or public.is_admin());

-- User-owned tables: owner only.
drop policy if exists own_all on public.prescriptions;
create policy own_all on public.prescriptions for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_all on public.user_medicines;
create policy own_all on public.user_medicines for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_all on public.medicine_schedules;
create policy own_all on public.medicine_schedules for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_all on public.reminder_logs;
create policy own_all on public.reminder_logs for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_all on public.medicine_inventory;
create policy own_all on public.medicine_inventory for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_all on public.medicine_translations;
create policy own_all on public.medicine_translations for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_all on public.medicine_comparisons;
create policy own_all on public.medicine_comparisons for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_all on public.prescription_items;
create policy own_all on public.prescription_items for all
  using (exists (select 1 from public.prescriptions r where r.id = prescription_id and r.user_id = auth.uid()))
  with check (exists (select 1 from public.prescriptions r where r.id = prescription_id and r.user_id = auth.uid()));

-- Admin-only tables. audit_logs has NO insert policy: only SECURITY DEFINER triggers write to it.
drop policy if exists admin_all on public.import_runs;
create policy admin_all on public.import_runs for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists audit_read on public.audit_logs;
create policy audit_read on public.audit_logs for select using (public.is_admin());

-- ======================================================
-- 0003_storage.sql
-- ======================================================
-- Private bucket for prescriptions + leaflets. Files live at <user_id>/<filename>.
-- Apply in Supabase SQL editor or via `npm run supabase:migrate`.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('prescriptions', 'prescriptions', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "rx_select_own" on storage.objects;
create policy "rx_select_own" on storage.objects for select to authenticated
  using (bucket_id = 'prescriptions' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "rx_insert_own" on storage.objects;
create policy "rx_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'prescriptions' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "rx_delete_own" on storage.objects;
create policy "rx_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'prescriptions' and (storage.foldername(name))[1] = auth.uid()::text);

-- ======================================================
-- 0004_service_areas.sql
-- ======================================================
-- Validated Bangladesh service areas: 64 localities across 36 districts.
-- Geographic reference rows only; no pharmacy or medicine records are seeded.
insert into public.service_areas (district, locality, lat, lng) values
  ('Dhaka', 'Dhanmondi', 23.7465, 90.3760),
  ('Dhaka', 'Mirpur', 23.8042, 90.3667),
  ('Dhaka', 'Uttara', 23.8759, 90.3795),
  ('Dhaka', 'Gulshan', 23.7925, 90.4078),
  ('Dhaka', 'Mohammadpur', 23.7658, 90.3584),
  ('Dhaka', 'Motijheel', 23.7330, 90.4172),
  ('Dhaka', 'Banani', 23.7937, 90.4066),
  ('Dhaka', 'Savar', 23.8583, 90.2667),
  ('Chattogram', 'Agrabad', 22.3264, 91.8123),
  ('Chattogram', 'Panchlaish', 22.3636, 91.8266),
  ('Chattogram', 'Nasirabad', 22.3675, 91.8168),
  ('Chattogram', 'Halishahar', 22.3372, 91.7825),
  ('Chattogram', 'Kotwali', 22.3384, 91.8367),
  ('Gazipur', 'Tongi', 23.8915, 90.4023),
  ('Gazipur', 'Joydebpur', 24.0023, 90.4264),
  ('Gazipur', 'Kaliakair', 24.0756, 90.2175),
  ('Narayanganj', 'Chashara', 23.6238, 90.4996),
  ('Narayanganj', 'Fatullah', 23.6420, 90.4789),
  ('Narayanganj', 'Siddhirganj', 23.6795, 90.5142),
  ('Sylhet', 'Zindabazar', 24.8949, 91.8687),
  ('Sylhet', 'Amberkhana', 24.9057, 91.8705),
  ('Sylhet', 'Upashahar', 24.8868, 91.8842),
  ('Rajshahi', 'Boalia', 24.3669, 88.6042),
  ('Rajshahi', 'Motihar', 24.3688, 88.6368),
  ('Rajshahi', 'Rajpara', 24.3745, 88.5840),
  ('Khulna', 'Sonadanga', 22.8168, 89.5449),
  ('Khulna', 'Khalishpur', 22.8536, 89.5378),
  ('Khulna', 'Daulatpur', 22.8783, 89.5205),
  ('Cumilla', 'Kandirpar', 23.4607, 91.1809),
  ('Cumilla', 'Tomchombridge', 23.4519, 91.1795),
  ('Mymensingh', 'Charpara', 24.7471, 90.4103),
  ('Mymensingh', 'Ganginarpar', 24.7565, 90.4072),
  ('Rangpur', 'Jahaj Company More', 25.7466, 89.2517),
  ('Rangpur', 'Dhap', 25.7623, 89.2371),
  ('Barishal', 'Sadar Road', 22.7010, 90.3711),
  ('Barishal', 'Nathullabad', 22.7124, 90.3534),
  ('Bogura', 'Satmatha', 24.8481, 89.3730),
  ('Bogura', 'Thanthania', 24.8340, 89.3765),
  ('Jashore', 'Doratana', 23.1664, 89.2135),
  ('Jashore', 'Chanchra', 23.1502, 89.2054),
  ('Cox''s Bazar', 'Kalatoli', 21.4172, 91.9818),
  ('Cox''s Bazar', 'Bazarghata', 21.4425, 91.9762),
  ('Tangail', 'Nirala More', 24.2513, 89.9167),
  ('Faridpur', 'Goalchamot', 23.6070, 89.8429),
  ('Dinajpur', 'Munshipara', 25.6279, 88.6332),
  ('Pabna', 'Abdul Hamid Road', 24.0064, 89.2372),
  ('Kushtia', 'Majampur', 23.9013, 89.1204),
  ('Noakhali', 'Maijdee Court', 22.8696, 91.0994),
  ('Feni', 'Trunk Road', 23.0159, 91.3976),
  ('Brahmanbaria', 'Kumarshil More', 23.9608, 91.1115),
  ('Chandpur', 'Kalibari', 23.2332, 90.6512),
  ('Lakshmipur', 'Lakshmipur Sadar', 22.9447, 90.8282),
  ('Narsingdi', 'Velanagar', 23.9229, 90.7177),
  ('Manikganj', 'Manikganj Bus Stand', 23.8617, 90.0003),
  ('Munshiganj', 'Munshiganj Sadar', 23.5422, 90.5305),
  ('Kishoreganj', 'Rathkhola', 24.4449, 90.7766),
  ('Jamalpur', 'Gatepar', 24.9375, 89.9378),
  ('Sherpur', 'Sherpur New Market', 25.0205, 90.0153),
  ('Netrokona', 'Boro Bazar', 24.8709, 90.7279),
  ('Moulvibazar', 'Choumuhana', 24.4829, 91.7774),
  ('Habiganj', 'Shayestaganj', 24.2742, 91.4547),
  ('Sunamganj', 'Traffic Point', 25.0658, 91.3950),
  ('Sirajganj', 'Bazar Station', 24.4534, 89.7007),
  ('Satkhira', 'Sultanpur', 22.7185, 89.0705)
on conflict (district, locality) do update
  set lat = excluded.lat, lng = excluded.lng;

-- ======================================================
-- 0005_medicine_search_and_starter.sql
-- ======================================================
-- Phase 3: Additive schema columns for bilingual search & clinical guide review tracking,
-- plus a carefully verified 16-medicine Bangladesh starter catalogue (labelled 'source_listed', NEVER 'verified').

-- 1. Non-destructive schema extensions
alter table public.medicines add column if not exists brand_name_bn text;
alter table public.medicines add column if not exists generic_name_bn text;

alter table public.medicine_ingredients add column if not exists icd11_code text;

alter table public.medicine_guides add column if not exists source_ref text;
alter table public.medicine_guides add column if not exists reviewed_at date;
alter table public.medicine_guides add column if not exists reviewed_by uuid references public.profiles (id) on delete set null;

create index if not exists medicines_manufacturer_idx on public.medicines (lower(manufacturer));
create index if not exists medicines_strength_idx on public.medicines (lower(strength));

-- 2. Official reference sources
insert into public.medicine_sources (name, url, licence_note, retrieved_at) values
  (
    'DGDA Allopathic Registered Drug Database (Bangladesh)',
    'https://dgda.gov.bd',
    'Public regulatory registry of the Directorate General of Drug Administration, Bangladesh (brand, generic, strength, dosage form, manufacturer). Starter records are labelled source_listed pending individual pharmacist/DAR verification.',
    '2026-12-01'
  ),
  (
    'WHO Model List of Essential Medicines & MedlinePlus (U.S. NLM)',
    'https://medlineplus.gov/druginformation.html',
    'Public-domain clinical drug monographs from the U.S. National Library of Medicine and WHO Essential Medicines reference. Stored as source_listed; not a substitute for pharmacist review.',
    '2026-12-01'
  )
on conflict (name, url) do update
  set licence_note = excluded.licence_note,
      retrieved_at = excluded.retrieved_at;

-- 3. Starter catalogue (16 real DGDA-registered Bangladesh medicines; DAR & price left NULL rather than guessed; status = source_listed)
with dgda_src as (
  select id from public.medicine_sources where name = 'DGDA Allopathic Registered Drug Database (Bangladesh)' limit 1
)
insert into public.medicines (
  brand_name, brand_name_bn, generic_name, generic_name_bn,
  normalized_brand, normalized_generic, strength, dosage_form, manufacturer,
  price_bdt, dgda_reg_no, source_id, source_ref, verification
)
select
  v.brand_name, v.brand_name_bn, v.generic_name, v.generic_name_bn,
  v.normalized_brand, v.normalized_generic, v.strength, v.dosage_form, v.manufacturer,
  null::numeric, null::text, dgda_src.id, v.source_ref, 'source_listed'::verification_status
from dgda_src, (values
  ('Napa', U&'\09A8\09BE\09AA\09BE', 'Paracetamol', U&'\09AA\09CD\09AF\09BE\09B0\09BE\09B8\09BF\099F\09BE\09AE\09B2', 'napa', 'paracetamol', '500 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Napa', U&'\09A8\09BE\09AA\09BE', 'Paracetamol', U&'\09AA\09CD\09AF\09BE\09B0\09BE\09B8\09BF\099F\09BE\09AE\09B2', 'napa', 'paracetamol', '120 mg/5 ml', 'Suspension', 'Beximco Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Napa Extra', U&'\09A8\09BE\09AA\09BE \098F\0995\09CD\09B8\099F\09CD\09B0\09BE', 'Paracetamol + Caffeine', U&'\09AA\09CD\09AF\09BE\09B0\09BE\09B8\09BF\099F\09BE\09AE\09B2 + \0995\09CD\09AF\09BE\09AB\09C7\0987\09A8', 'napa extra', 'paracetamol + caffeine', '500 mg + 65 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Ace', U&'\098F\0987\09B8', 'Paracetamol', U&'\09AA\09CD\09AF\09BE\09B0\09BE\09B8\09BF\099F\09BE\09AE\09B2', 'ace', 'paracetamol', '500 mg', 'Tablet', 'Square Pharmaceuticals PLC', 'DGDA Allopathic Registry'),
  ('Seclo', U&'\09B8\09C7\0995\09B2\09CB', 'Omeprazole', U&'\0993\09AE\09BF\09AA\09CD\09B0\09BE\099C\09B2', 'seclo', 'omeprazole', '20 mg', 'Capsule', 'Square Pharmaceuticals PLC', 'DGDA Allopathic Registry'),
  ('Sergel', U&'\09B8\09BE\09B0\09CD\099C\09C7\09B2', 'Esomeprazole', U&'\0987\09B8\09CB\09AE\09BF\09AA\09CD\09B0\09BE\099C\09B2', 'sergel', 'esomeprazole', '20 mg', 'Capsule', 'Healthcare Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Maxpro', U&'\09AE\09CD\09AF\09BE\0995\09CD\09B8\09AA\09CD\09B0\09CB', 'Esomeprazole', U&'\0987\09B8\09CB\09AE\09BF\09AA\09CD\09B0\09BE\099C\09B2', 'maxpro', 'esomeprazole', '20 mg', 'Tablet', 'Renata PLC', 'DGDA Allopathic Registry'),
  ('Pantonix', U&'\09AA\09CD\09AF\09BE\09A8\09CD\099F\09CB\09A8\09BF\0995\09CD\09B8', 'Pantoprazole', U&'\09AA\09CD\09AF\09BE\09A8\09CD\099F\09CB\09AA\09CD\09B0\09BE\099C\09B2', 'pantonix', 'pantoprazole', '20 mg', 'Tablet', 'Incepta Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Monas', U&'\09AE\09CB\09A8\09BE\09B8', 'Montelukast', U&'\09AE\09A8\09CD\099F\09BF\09B2\09C1\0995\09BE\09B8\09CD\099F', 'monas', 'montelukast', '10 mg', 'Tablet', 'The ACME Laboratories Ltd.', 'DGDA Allopathic Registry'),
  ('Fexo', U&'\09AB\09C7\0995\09CD\09B8\09CB', 'Fexofenadine Hydrochloride', U&'\09AB\09C7\0995\09CD\09B8\09CB\09AB\09C7\09A8\09BE\09A1\09BF\09A8', 'fexo', 'fexofenadine hydrochloride', '120 mg', 'Tablet', 'Square Pharmaceuticals PLC', 'DGDA Allopathic Registry'),
  ('Alatrol', U&'\0985\09CD\09AF\09BE\09B2\09BE\099F\09CD\09B0\09B2', 'Cetirizine Dihydrochloride', U&'\09B8\09C7\099F\09BF\09B0\09BF\099C\09BF\09A8', 'alatrol', 'cetirizine dihydrochloride', '10 mg', 'Tablet', 'Square Pharmaceuticals PLC', 'DGDA Allopathic Registry'),
  ('Zimax', U&'\099C\09BF\09AE\09CD\09AF\09BE\0995\09CD\09B8', 'Azithromycin', U&'\0985\09CD\09AF\09BE\099C\09BF\09A5\09CD\09B0\09CB\09AE\09BE\0987\09B8\09BF\09A8', 'zimax', 'azithromycin', '500 mg', 'Tablet', 'Square Pharmaceuticals PLC', 'DGDA Allopathic Registry'),
  ('Comet', U&'\0995\09AE\09C7\099F', 'Metformin Hydrochloride', U&'\09AE\09C7\099F\09AB\09B0\09AE\09BF\09A8', 'comet', 'metformin hydrochloride', '500 mg', 'Tablet', 'Square Pharmaceuticals PLC', 'DGDA Allopathic Registry'),
  ('Amdocal', U&'\0985\09CD\09AF\09BE\09AE\09A1\09CB\0995\09CD\09AF\09BE\09B2', 'Amlodipine', U&'\0985\09CD\09AF\09BE\09AE\09B2\09CB\09A1\09BF\09AA\09BF\09A8', 'amdocal', 'amlodipine', '5 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Bizoran', U&'\09AC\09BF\099C\09CB\09B0\09BE\09A8', 'Amlodipine + Olmesartan Medoxomil', U&'\0985\09CD\09AF\09BE\09AE\09B2\09CB\09A1\09BF\09AA\09BF\09A8 + \0993\09B2\09AE\09C7\09B8\09BE\09B0\09CD\099F\09BE\09A8', 'bizoran', 'amlodipine + olmesartan medoxomil', '5 mg + 20 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Orsaline-N', U&'\0993\09B0\09B8\09CD\09AF\09BE\09B2\09BE\0987\09A8-\098F\09A8', 'Oral Rehydration Salts', U&'\0993\09B0\09BE\09B2 \09B0\09BF\09B9\09BE\0987\09A1\09CD\09B0\09C7\09B6\09A8 \09B8\09B2\09CD\099F', 'orsaline n', 'oral rehydration salts', '20.5 g', 'Oral Powder', 'SMC Enterprise Ltd.', 'DGDA Allopathic Registry')
) as v(brand_name, brand_name_bn, generic_name, generic_name_bn, normalized_brand, normalized_generic, strength, dosage_form, manufacturer, source_ref)
on conflict (normalized_brand, strength, dosage_form, manufacturer) do update
  set brand_name_bn = excluded.brand_name_bn,
      generic_name_bn = excluded.generic_name_bn;

-- 4. Active ingredients for all 16 starter medicines
insert into public.medicine_ingredients (medicine_id, ingredient_name, normalized_name, strength)
select m.id, i.ingredient_name, i.normalized_name, i.ing_strength
from public.medicines m
join (values
  ('napa', '500 mg', 'Tablet', 'Paracetamol', 'paracetamol', '500 mg'),
  ('napa', '120 mg/5 ml', 'Suspension', 'Paracetamol', 'paracetamol', '120 mg/5 ml'),
  ('napa extra', '500 mg + 65 mg', 'Tablet', 'Paracetamol', 'paracetamol', '500 mg'),
  ('napa extra', '500 mg + 65 mg', 'Tablet', 'Caffeine', 'caffeine', '65 mg'),
  ('ace', '500 mg', 'Tablet', 'Paracetamol', 'paracetamol', '500 mg'),
  ('seclo', '20 mg', 'Capsule', 'Omeprazole', 'omeprazole', '20 mg'),
  ('sergel', '20 mg', 'Capsule', 'Esomeprazole', 'esomeprazole', '20 mg'),
  ('maxpro', '20 mg', 'Tablet', 'Esomeprazole', 'esomeprazole', '20 mg'),
  ('pantonix', '20 mg', 'Tablet', 'Pantoprazole', 'pantoprazole', '20 mg'),
  ('monas', '10 mg', 'Tablet', 'Montelukast', 'montelukast', '10 mg'),
  ('fexo', '120 mg', 'Tablet', 'Fexofenadine Hydrochloride', 'fexofenadine hydrochloride', '120 mg'),
  ('alatrol', '10 mg', 'Tablet', 'Cetirizine Dihydrochloride', 'cetirizine dihydrochloride', '10 mg'),
  ('zimax', '500 mg', 'Tablet', 'Azithromycin', 'azithromycin', '500 mg'),
  ('comet', '500 mg', 'Tablet', 'Metformin Hydrochloride', 'metformin hydrochloride', '500 mg'),
  ('amdocal', '5 mg', 'Tablet', 'Amlodipine', 'amlodipine', '5 mg'),
  ('bizoran', '5 mg + 20 mg', 'Tablet', 'Amlodipine', 'amlodipine', '5 mg'),
  ('bizoran', '5 mg + 20 mg', 'Tablet', 'Olmesartan Medoxomil', 'olmesartan medoxomil', '20 mg'),
  ('orsaline n', '20.5 g', 'Oral Powder', 'Oral Rehydration Salts', 'oral rehydration salts', '20.5 g')
) as i(normalized_brand, m_strength, m_form, ingredient_name, normalized_name, ing_strength)
  on m.normalized_brand = i.normalized_brand and m.strength = i.m_strength and m.dosage_form = i.m_form
on conflict (medicine_id, normalized_name) do nothing;

-- 5. Separate clinical reference summaries (source_listed from public-domain NLM MedlinePlus / WHO EML; reviewed_at = NULL)
with clin_src as (
  select id from public.medicine_sources where name = 'WHO Model List of Essential Medicines & MedlinePlus (U.S. NLM)' limit 1
)
insert into public.medicine_guides (
  medicine_id, uses, mechanism, benefits, side_effects, warnings, contraindications, pregnancy_info, storage,
  source_id, source_ref, reviewed_at, verification
)
select
  m.id, g.uses, g.mechanism, g.benefits, g.side_effects, g.warnings, g.contraindications, g.pregnancy_info, g.storage,
  clin_src.id, g.source_ref, null::date, 'source_listed'::verification_status
from clin_src, public.medicines m
join (values
  (
    'napa', '500 mg', 'Tablet',
    'Relief of mild-to-moderate pain and reduction of fever.',
    'Analgesic and antipyretic acting primarily in the central nervous system by inhibiting prostaglandin synthesis.',
    'Reduces fever and relieves headache, toothache, and musculoskeletal discomfort without gastric mucosal irritation typical of NSAIDs.',
    'Uncommon at recommended limits; rare skin rash or hypersensitivity reactions.',
    'Exceeding maximum daily paracetamol limits or combining multiple paracetamol-containing products can cause severe, potentially fatal liver injury. Avoid alcohol excess.',
    'Severe active hepatic impairment or known hypersensitivity to paracetamol.',
    'Widely used in pregnancy when clinically indicated; consult a doctor before use.',
    'Store below 30 C in a dry place, protected from light and out of reach of children.',
    'MedlinePlus NLM: Acetaminophen; WHO EML 23rd List'
  ),
  (
    'seclo', '20 mg', 'Capsule',
    'Gastroesophageal reflux disease (GERD), peptic ulcer disease, and erosive esophagitis as prescribed.',
    'Proton pump inhibitor (PPI) that suppresses gastric acid secretion by inhibiting the H+/K+-ATPase pump in gastric parietal cells.',
    'Decreases stomach acid exposure, supporting healing of acid-related esophageal and gastroduodenal mucosal injury.',
    'Headache, abdominal pain, nausea, diarrhoea, flatulence.',
    'Prolonged use may be associated with hypomagnesemia, vitamin B12 deficiency, Clostridioides difficile diarrhoea, or bone fracture risk. Alarm symptoms (dysphagia, weight loss, GI bleeding) require medical evaluation.',
    'Known hypersensitivity to omeprazole or substituted benzimidazoles; concomitant rilpivirine-containing products.',
    'Use during pregnancy or breastfeeding only under medical advice.',
    'Store below 25 C in a dry place, protected from moisture and light.',
    'MedlinePlus NLM: Omeprazole; WHO EML 23rd List'
  ),
  (
    'zimax', '500 mg', 'Tablet',
    'Treatment of susceptible bacterial infections only when prescribed by a registered physician.',
    'Macrolide antibacterial agent that binds the 50S ribosomal subunit of susceptible bacteria and inhibits bacterial protein synthesis.',
    'Treats confirmed or strongly suspected susceptible bacterial infections; ineffective against viral colds or influenza.',
    'Nausea, diarrhoea, abdominal cramping, vomiting, headache.',
    'Antibiotic misuse promotes antimicrobial resistance. May prolong cardiac QT interval or cause hepatotoxicity and C. difficile-associated diarrhoea.',
    'History of cholestatic jaundice/hepatic dysfunction with prior azithromycin use or macrolide hypersensitivity.',
    'Use only when prescribed by a physician after benefit-risk assessment.',
    'Store below 30 C in a dry place away from children.',
    'MedlinePlus NLM: Azithromycin; WHO EML Watch Group'
  ),
  (
    'comet', '500 mg', 'Tablet',
    'Management of type 2 diabetes mellitus alongside diet and physical activity, under physician supervision.',
    'Biguanide antihyperglycaemic agent that decreases hepatic glucose production, reduces intestinal glucose absorption, and improves insulin sensitivity.',
    'Lowers fasting and postprandial blood glucose with a low intrinsic risk of hypoglycaemia when used as monotherapy.',
    'Gastrointestinal upset (nausea, diarrhoea, metallic taste), vitamin B12 reduction with long-term therapy.',
    'Rare but serious risk of lactic acidosis, particularly in severe renal dysfunction, acute dehydration, sepsis, hypoxia, or iodinated contrast administration.',
    'Severe renal impairment (eGFR < 30 mL/min/1.73 m2), acute or chronic metabolic acidosis, diabetic ketoacidosis.',
    'Glycaemic management in pregnancy should be directed by a physician.',
    'Store below 30 C in a dry place protected from moisture.',
    'MedlinePlus NLM: Metformin; WHO EML 23rd List'
  ),
  (
    'amdocal', '5 mg', 'Tablet',
    'Management of hypertension and chronic stable or vasospastic angina under medical supervision.',
    'Dihydropyridine calcium-channel blocker that relaxes vascular smooth muscle and dilates peripheral and coronary arteries.',
    'Reduces arterial blood pressure and myocardial oxygen demand.',
    'Peripheral ankle oedema, flushing, headache, dizziness, palpitations.',
    'Symptomatic hypotension or worsening angina may rarely occur upon initiation in severe obstructive coronary disease. Do not stop antihypertensive therapy abruptly without medical advice.',
    'Known hypersensitivity to dihydropyridines, severe hypotension, or cardiogenic shock.',
    'Consult a physician during pregnancy or breastfeeding.',
    'Store below 30 C protected from light and moisture.',
    'MedlinePlus NLM: Amlodipine; WHO EML 23rd List'
  ),
  (
    'orsaline n', '20.5 g', 'Oral Powder',
    'Prevention and replacement of fluid and electrolyte loss due to acute diarrhoea or vomiting.',
    'Glucose-electrolyte oral rehydration solution utilizing sodium-glucose cotransport (SGLT1) in the small intestine to promote water and sodium absorption.',
    'Restores hydration and electrolytes safely when dissolved in the exact volume of clean drinking water specified on the sachet.',
    'Vomiting if administered too rapidly; hypernatraemia if mixed with insufficient water.',
    'Must be reconstituted with the exact recommended volume of safe drinking water; do not boil the prepared solution. Seek urgent medical care for severe dehydration, persistent vomiting, bloody stools, or lethargy.',
    'Intestinal obstruction, paralytic ileus, or severe hemodynamic shock requiring intravenous resuscitation.',
    'Safe for use during pregnancy and lactation when oral rehydration is indicated.',
    'Store unopened sachets in a cool, dry place; discard unused reconstituted solution after 24 hours.',
    'WHO/UNICEF Oral Rehydration Salts Monograph; WHO EML 23rd List'
  )
) as g(normalized_brand, m_strength, m_form, uses, mechanism, benefits, side_effects, warnings, contraindications, pregnancy_info, storage, source_ref)
  on m.normalized_brand = g.normalized_brand and m.strength = g.m_strength and m.dosage_form = g.m_form
on conflict (medicine_id) do update
  set source_ref = excluded.source_ref;

-- 6. Source-backed reference drug interactions
with clin_src as (
  select id from public.medicine_sources where name = 'WHO Model List of Essential Medicines & MedlinePlus (U.S. NLM)' limit 1
)
insert into public.drug_interactions (ingredient_a, ingredient_b, severity, description, source_id, source_ref, verified)
select i.a, i.b, i.sev::interaction_severity, i.descr, clin_src.id, i.sref, true
from clin_src, (values
  ('amlodipine', 'simvastatin', 'moderate', 'Co-administration of amlodipine increases simvastatin exposure and may elevate the risk of muscle injury (myopathy); simvastatin dose limits and medical review apply.', 'MedlinePlus NLM: Amlodipine'),
  ('azithromycin', 'warfarin', 'major', 'Azithromycin may potentiate the anticoagulant effect of warfarin and increase bleeding risk; close INR monitoring and physician advice are required.', 'MedlinePlus NLM: Azithromycin'),
  ('caffeine', 'ciprofloxacin', 'moderate', 'Ciprofloxacin inhibits hepatic metabolism of caffeine and can increase jitteriness, insomnia, or palpitations.', 'MedlinePlus NLM: Ciprofloxacin')
) as i(a, b, sev, descr, sref)
on conflict (ingredient_a, ingredient_b) do nothing;

-- ======================================================
-- 0006_mediexpiry_inventory.sql
-- ======================================================
-- Phase 7: Non-destructive personal medicine cabinet & expiry fields + private cabinet photo storage.
-- Strict RLS (`own_all` on public.medicine_inventory and owner-folder policies on `medicine_photos`) preserved.

-- 1. Extend public.medicine_inventory with optional cabinet tracking metadata
alter table public.medicine_inventory add column if not exists brand_name text;
alter table public.medicine_inventory add column if not exists generic_name text;
alter table public.medicine_inventory add column if not exists strength text;
alter table public.medicine_inventory add column if not exists dosage_form text;
alter table public.medicine_inventory add column if not exists storage_location text;
alter table public.medicine_inventory add column if not exists purchase_date date;
alter table public.medicine_inventory add column if not exists notes text;
alter table public.medicine_inventory add column if not exists image_path text;
alter table public.medicine_inventory add column if not exists archived boolean not null default false;
alter table public.medicine_inventory add column if not exists archived_at timestamptz;
alter table public.medicine_inventory add column if not exists updated_at timestamptz not null default now();

do $$ begin
  alter table public.medicine_inventory
    add constraint medicine_inventory_image_owner
    check (image_path is null or image_path like user_id::text || '/%');
exception when duplicate_object then null;
end;
$$;

create index if not exists medicine_inventory_user_active_idx
  on public.medicine_inventory (user_id, archived, expiry_date);

-- 2. Updated timestamp and audit trail triggers
drop trigger if exists inventory_touch on public.medicine_inventory;
create trigger inventory_touch
  before update on public.medicine_inventory
  for each row execute function public.touch_updated_at();

drop trigger if exists audit_medicine_inventory on public.medicine_inventory;
create trigger audit_medicine_inventory
  after insert or update or delete on public.medicine_inventory
  for each row execute function public.audit_row();

-- 3. Private storage bucket for personal medicine package photos (<user_id>/<filename>)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('medicine_photos', 'medicine_photos', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "medphoto_select_own" on storage.objects;
create policy "medphoto_select_own" on storage.objects for select to authenticated
  using (bucket_id = 'medicine_photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "medphoto_insert_own" on storage.objects;
create policy "medphoto_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'medicine_photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "medphoto_delete_own" on storage.objects;
create policy "medphoto_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'medicine_photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- ======================================================
-- 0007_meditranslate_documents.sql
-- ======================================================
-- Phase 8: Non-destructive MediTranslate document provenance & private leaflet storage.
-- Preserves existing `own_all` RLS policy on public.medicine_translations.

-- 1. Extend public.medicine_translations with provenance, extracted section JSON & review state
alter table public.medicine_translations add column if not exists document_title text;
alter table public.medicine_translations add column if not exists document_path text;
alter table public.medicine_translations add column if not exists document_mime text;
alter table public.medicine_translations add column if not exists page_count int not null default 1 check (page_count >= 1);
alter table public.medicine_translations add column if not exists extraction_method text;
alter table public.medicine_translations add column if not exists ocr_confidence numeric(5, 2);
alter table public.medicine_translations add column if not exists sections_json jsonb;
alter table public.medicine_translations add column if not exists engine_version text;
alter table public.medicine_translations add column if not exists review_status text not null default 'machine_draft';
alter table public.medicine_translations add column if not exists updated_at timestamptz not null default now();

do $$ begin
  alter table public.medicine_translations
    add constraint medicine_translations_review_chk
    check (review_status in ('machine_draft', 'user_reviewed', 'needs_pharmacist_review'));
exception when duplicate_object then null;
end;
$$;

do $$ begin
  alter table public.medicine_translations
    add constraint medicine_translations_doc_owner
    check (document_path is null or document_path like user_id::text || '/%');
exception when duplicate_object then null;
end;
$$;

-- 2. Updated timestamp and audit trail triggers
drop trigger if exists translations_touch on public.medicine_translations;
create trigger translations_touch
  before update on public.medicine_translations
  for each row execute function public.touch_updated_at();

drop trigger if exists audit_medicine_translations on public.medicine_translations;
create trigger audit_medicine_translations
  after insert or update or delete on public.medicine_translations
  for each row execute function public.audit_row();

-- 3. Private storage bucket for uploaded medicine leaflets (<user_id>/<filename>)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('leaflet_documents', 'leaflet_documents', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "leaflet_select_own" on storage.objects;
create policy "leaflet_select_own" on storage.objects for select to authenticated
  using (bucket_id = 'leaflet_documents' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "leaflet_insert_own" on storage.objects;
create policy "leaflet_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'leaflet_documents' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "leaflet_delete_own" on storage.objects;
create policy "leaflet_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'leaflet_documents' and (storage.foldername(name))[1] = auth.uid()::text);

-- ======================================================
-- 0008_medisafe_medicompare.sql
-- ======================================================
-- MedicineKhoj: Phase 9 MediSafe + MediCompare additive migration (idempotent, 7-bit ASCII)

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

-- ======================================================
-- 0009_pharmacy_onboarding.sql
-- ======================================================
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

-- Enable RLS on migration tracking table (admin read-only)
alter table public.schema_migrations enable row level security;
drop policy if exists admin_read_migrations on public.schema_migrations;
create policy admin_read_migrations on public.schema_migrations for select using (public.is_admin());

-- Record applied migration versions
insert into public.schema_migrations (version, filename) values
  ('0001', '0001_schema.sql'),
  ('0002', '0002_rls.sql'),
  ('0003', '0003_storage.sql'),
  ('0004', '0004_service_areas.sql'),
  ('0005', '0005_medicine_search_and_starter.sql'),
  ('0006', '0006_mediexpiry_inventory.sql'),
  ('0007', '0007_meditranslate_documents.sql'),
  ('0008', '0008_medisafe_medicompare.sql'),
  ('0009', '0009_pharmacy_onboarding.sql')
on conflict (version) do nothing;

notify pgrst, 'reload schema';

COMMIT;
