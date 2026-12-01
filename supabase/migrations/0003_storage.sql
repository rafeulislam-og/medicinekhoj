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
