-- Phase 2. Apply only to an approved development project with Supabase Auth.
begin;
create schema if not exists finvas_private;
revoke all on schema finvas_private from public, anon, authenticated;

create table public.profiles (
 id uuid primary key default gen_random_uuid(),
 display_name text not null check(length(trim(display_name)) between 1 and 120),
 language text check(language in ('en','ta','hi','kn','te','ml')),
 is_active boolean not null default true
);
create table public.auth_identities (
 id uuid primary key default gen_random_uuid(),
 profile_id uuid not null references public.profiles,
 provider text not null default 'supabase',
 subject uuid not null references auth.users(id) on delete cascade,
 unique(provider,subject), unique(profile_id,provider)
);
create table public.tenants (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(trim(name)) between 1 and 150),
 time_zone text not null default 'Asia/Kolkata',
 is_active boolean not null default true
);
create table public.platform_roles (
 profile_id uuid primary key references public.profiles,
 role text not null default 'platform_owner' check(role='platform_owner'),
 is_active boolean not null default true
);
create table public.tenant_memberships (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants,
 profile_id uuid not null references public.profiles,
 role text not null check(role in ('tenant_owner','collection_admin')),
 is_active boolean not null default true,
 unique(tenant_id,profile_id), unique(tenant_id,id,role)
);
create index memberships_by_profile on public.tenant_memberships(profile_id,tenant_id) where is_active;
create table public.customers (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants,
 customer_code text not null check(length(trim(customer_code)) between 1 and 40),
 full_name text not null check(length(trim(full_name)) between 1 and 150),
 email text,
 unique(tenant_id,id), unique(tenant_id,customer_code)
);
create index customers_by_name on public.customers(tenant_id,full_name,id);
create table public.customer_assignments (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants,
 customer_id uuid not null,
 membership_id uuid not null,
 role text not null default 'collection_admin' check(role='collection_admin'),
 foreign key (tenant_id,customer_id) references public.customers(tenant_id,id),
 foreign key (tenant_id,membership_id,role) references public.tenant_memberships(tenant_id,id,role),
 unique(tenant_id,customer_id,membership_id)
);
create index assignments_by_member on public.customer_assignments(tenant_id,membership_id);
create table public.audit_logs (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid references public.tenants,
 actor_id uuid references public.profiles,
 action text not null,
 record_id uuid not null,
 created_at timestamptz not null default now()
);
create index audit_by_tenant on public.audit_logs(tenant_id,created_at desc);
create index audit_by_actor on public.audit_logs(actor_id);

-- Only the current caller can be resolved. No client-supplied user argument.
create function finvas_private.actor() returns uuid
 language sql stable security definer set search_path='' as $$
 select p.id from public.auth_identities i join public.profiles p on p.id=i.profile_id
 where p.is_active and i.provider='supabase' and i.subject=(select auth.uid())
$$;
create function finvas_private.is_owner() returns boolean
 language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.platform_roles
   where is_active and profile_id=(select finvas_private.actor()))
$$;
create function finvas_private.scope(company uuid) returns text
 language sql stable security definer set search_path='' as $$
 select m.role from public.tenant_memberships m join public.tenants t on t.id=m.tenant_id
 where m.tenant_id=company and t.is_active and m.is_active
 and m.profile_id=(select finvas_private.actor())
 and not (select finvas_private.is_owner())
$$;
create function finvas_private.touch_record() returns trigger
 language plpgsql set search_path='' as $$
 begin new.updated_at=now(); return new; end
$$;
create function finvas_private.audit_change() returns trigger
 language plpgsql security definer set search_path='' as $$
 declare row_data jsonb := case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 begin
 insert into public.audit_logs(tenant_id,actor_id,action,record_id)
 values (case when tg_table_name='tenants' then (row_data->>'id')::uuid else (row_data->>'tenant_id')::uuid end,
 finvas_private.actor(), tg_table_name||'.'||lower(tg_op),coalesce(row_data->>'id',row_data->>'profile_id')::uuid);
 return null;
 end
$$;
do $$
declare tab text;
begin
 foreach tab in array array['profiles','auth_identities','tenants','platform_roles','tenant_memberships','customers','customer_assignments','audit_logs']
 loop
  execute format('alter table public.%I enable row level security',tab);
  execute format('revoke all on public.%I from public,anon,authenticated',tab);
  if tab <> 'audit_logs' then
   execute format('alter table public.%I add column created_at timestamptz not null default now(), add column updated_at timestamptz not null default now()',tab);
   execute format('create trigger touch before update on public.%I for each row execute function finvas_private.touch_record()',tab);
   execute format('create trigger audit after insert or update or delete on public.%I for each row execute function finvas_private.audit_change()',tab);
  end if;
 end loop;
end $$;
revoke execute on all functions in schema finvas_private from public,anon,authenticated;
grant usage on schema finvas_private to authenticated;
grant execute on function finvas_private.actor(),finvas_private.scope(uuid),finvas_private.is_owner() to authenticated;

-- Read-only first milestone, except the user's own language preference.
grant select on public.profiles, public.tenants, public.tenant_memberships, public.platform_roles, public.customer_assignments to authenticated;
grant select(id,tenant_id,full_name,customer_code) on public.customers to authenticated;
grant update(language) on public.profiles to authenticated;
create policy my_profile on public.profiles for select to authenticated
 using(id=(select finvas_private.actor()));
create policy my_language on public.profiles for update to authenticated
 using(id=(select finvas_private.actor())) with check(id=(select finvas_private.actor()));
create policy platform_access on public.platform_roles for select to authenticated
 using(is_active and profile_id=(select finvas_private.actor()));
create policy my_companies on public.tenants for select to authenticated
 using((select finvas_private.is_owner()) or finvas_private.scope(id) is not null);
create policy active_memberships on public.tenant_memberships for select to authenticated
 using(profile_id=(select finvas_private.actor()) and is_active and role=finvas_private.scope(tenant_id));
create policy visible_assignments on public.customer_assignments for select to authenticated
 using(finvas_private.scope(tenant_id)='tenant_owner' or
 exists(select 1 from public.tenant_memberships m where m.id=membership_id and m.tenant_id=customer_assignments.tenant_id));
create policy visible_borrowers on public.customers for select to authenticated
 using(finvas_private.scope(tenant_id)='tenant_owner' or
 exists(select 1 from public.customer_assignments a where a.tenant_id=customers.tenant_id and a.customer_id=customers.id));
commit;
