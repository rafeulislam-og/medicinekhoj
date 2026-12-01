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
