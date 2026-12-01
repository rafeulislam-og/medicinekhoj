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
