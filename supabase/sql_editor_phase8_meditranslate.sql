-- MedicineKhoj: Phase 8 MediTranslate Migration (0007)
-- Target project: mqcqtycbljbwkiukoswg
-- Safe & idempotent: paste entire contents into Supabase SQL Editor (ensure NO partial text is selected) and Run.

BEGIN;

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

drop trigger if exists translations_touch on public.medicine_translations;
create trigger translations_touch
  before update on public.medicine_translations
  for each row execute function public.touch_updated_at();

drop trigger if exists audit_medicine_translations on public.medicine_translations;
create trigger audit_medicine_translations
  after insert or update or delete on public.medicine_translations
  for each row execute function public.audit_row();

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

insert into public.schema_migrations (version, filename)
values ('0007', '0007_meditranslate_documents.sql')
on conflict (version) do nothing;

notify pgrst, 'reload schema';

COMMIT;
