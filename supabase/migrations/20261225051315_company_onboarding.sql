begin;
-- Only the name can be supplied from a staff browser. IDs, timestamps,
-- time zone and initial status are determined by the database.
grant insert(name) on public.tenants to authenticated;
create policy platform_create_company on public.tenants for insert to authenticated
 with check ((select finvas_private.is_owner()) and name = btrim(name) and name ~ '[^[:space:]]');
commit;
