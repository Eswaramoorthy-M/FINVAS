-- Physical cash and field expenses are separate from borrower balances.
begin;
create table finvas_private.field_expenses (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, agent uuid not null,
 code text not null, business_date date not null, amount bigint not null check(amount between 1 and 99999999900),
 method text not null check(method in ('Cash','UPI','Bank transfer')),
 category text not null check(category in ('Fuel','Travel','Meals','Parking','Other')),
 note text not null, reference text not null, created_at timestamptz not null default now(),
 reversed_on date, reversed_by uuid references public.profiles, reason text,
 foreign key(tenant_id,agent) references public.tenant_memberships(tenant_id,id),
 unique(tenant_id,code)
);
create table finvas_private.cash_movements (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, agent uuid not null,
 code text not null, business_date date not null, amount bigint not null check(amount between 1 and 99999999900),
 kind text not null check(kind in ('Opening','Deposit','Handover')),
 status text not null check(status in ('Posted','Pending','Accepted','Declined','Reversed')),
 reference text not null, created_at timestamptz not null default now(),
 reviewed_on date, reviewed_by uuid references public.profiles, reason text,
 foreign key(tenant_id,agent) references public.tenant_memberships(tenant_id,id),
 unique(tenant_id,code),
 check(case when kind='Handover' then status in ('Pending','Accepted','Declined') else status in ('Posted','Reversed') end)
);
create unique index one_opening on finvas_private.cash_movements(tenant_id) where kind='Opening' and status='Posted';
create index movement_agent on finvas_private.cash_movements(tenant_id,agent,business_date);
create index expenses_agent on finvas_private.field_expenses(tenant_id,agent,business_date);
alter table finvas_private.cash_movements enable row level security;
alter table finvas_private.field_expenses enable row level security;
revoke all on finvas_private.cash_movements,finvas_private.field_expenses from public,anon,authenticated;
create trigger audit after insert or update on finvas_private.cash_movements for each row execute function finvas_private.audit_change();
create trigger audit after insert or update on finvas_private.field_expenses for each row execute function finvas_private.audit_change();

-- NULL member is the shared company till. Only posted cash, never digital payments or renewal offsets.
create function finvas_private.cash_available(t uuid, member uuid) returns bigint
language sql stable set search_path='' as $$
 select (
  coalesce((select sum(l.amount) from finvas_private.ledger_entries l
   join finvas_private.collections c on c.tenant_id=t and c.id=l.collection_id
   join public.tenant_memberships m on m.tenant_id=t and m.id=c.agent
   where l.tenant_id=t and c.method='Cash' and
    (m.id=member or (member is null and m.role='tenant_owner'))),0)
  -coalesce((select sum(x.amount) from finvas_private.field_expenses x
   join public.tenant_memberships m on m.tenant_id=t and m.id=x.agent
   where x.tenant_id=t and x.method='Cash' and x.reversed_on is null and
   (x.agent=member or (member is null and m.role='tenant_owner'))),0)
  +case when member is null then
    coalesce((select sum(amount) from finvas_private.cash_movements where tenant_id=t and status in ('Accepted','Posted')),0)
    -coalesce((select sum(principal) from finvas_private.disbursements where tenant_id=t and method='Cash'),0)
   else -coalesce((select sum(amount) from finvas_private.cash_movements where tenant_id=t and agent=member and status in ('Pending','Accepted')),0)
   end
 )::bigint
$$;

-- workspace_command holds the tenant row lock and records the idempotency key.
create function finvas_private.record_irrupu(t uuid, op text, b jsonb, m uuid, r text, d date)
returns jsonb language plpgsql set search_path='' as $$
declare
 actor uuid:=finvas_private.actor(); is_owner boolean:=r='tenant_owner';
 ref text:=btrim(coalesce(b->>'reference','')); explanation text:=btrim(coalesce(b->>'reason',''));
 entry text:=b->>'id'; kind_name text:=b->>'kind'; value_paise bigint; available bigint;
begin
 if r not in ('tenant_owner','collection_admin') or m is null then raise exception 'Access denied';end if;
 if (select development_lending from finvas_private.configuration) is not true then raise exception 'Development lending disabled';end if;
 if b->>'date' is distinct from d::text then raise exception 'Check amount and date';end if;
 if op in ('expense','cash_entry') then
   if jsonb_typeof(b->'reference') is distinct from 'string' or jsonb_typeof(b->'amount') is distinct from 'number' or b->>'amount' !~ '^[1-9][0-9]{0,10}$'
     or (b->>'amount')::bigint>99999999900 or length(ref)>100 then raise exception 'Check amount and date';end if;
   value_paise:=(b->>'amount')::bigint;
   available:=finvas_private.cash_available(t,case when not is_owner then m end);
   if op='expense' then
     if coalesce(b->>'method','') not in ('Cash','Bank transfer','UPI')
      or coalesce(b->>'category','') not in ('Fuel','Travel','Meals','Parking','Other')
      or jsonb_typeof(b->'note') is distinct from 'string' or b->>'note' !~ '[^[:space:]]' or length(b->>'note')>100
      or (b->>'method'<>'Cash' and ref !~ '[^[:space:]]') then raise exception 'Check expense details';end if;
     if b->>'method'='Cash' and value_paise>available then raise exception 'Insufficient cash in hand';end if;
     insert into finvas_private.field_expenses(tenant_id,agent,code,business_date,amount,method,category,note,reference)
       values(t,m,finvas_private.code('EX'),d,value_paise,b->>'method',b->>'category',btrim(b->>'note'),ref)
       returning code into entry;
   else
     if kind_name is null or (is_owner and kind_name not in ('Opening','Deposit')) or (not is_owner and kind_name<>'Handover')
       then raise exception 'Access denied';end if;
     if ref !~ '[^[:space:]]' or jsonb_typeof(b->'reference') is distinct from 'string' then raise exception 'Complete the required fields';end if;
     if kind_name='Opening' and exists(select from finvas_private.cash_movements where tenant_id=t and kind='Opening' and status='Posted')
       then raise exception 'Opening cash already recorded';end if;
     if kind_name='Handover' and value_paise>available then raise exception 'Insufficient cash in hand';end if;
     insert into finvas_private.cash_movements(tenant_id,agent,code,business_date,amount,kind,status,reference)
       values(t,m,finvas_private.code('CH'),d,value_paise,kind_name,case when is_owner then 'Posted' else 'Pending' end,ref)
       returning code into entry;
   end if;
 else
   if not is_owner then raise exception 'Access denied';end if;
   if op<>'accept_cash' and (explanation !~ '[^[:space:]]' or length(explanation)>100) then raise exception 'Complete the required fields';end if;
   if op='reverse_expense' then
     update finvas_private.field_expenses set reversed_on=d,reversed_by=actor,reason=explanation
      where tenant_id=t and code=entry and reversed_on is null;
   elsif op in ('accept_cash','decline_cash','reverse_cash') then
     update finvas_private.cash_movements set reviewed_on=d,reviewed_by=actor,reason=nullif(explanation,''),
       status=case op when 'accept_cash' then 'Accepted' when 'decline_cash' then 'Declined' else 'Reversed' end
      where tenant_id=t and code=entry and status=case when op='reverse_cash' then 'Posted' else 'Pending' end;
   else raise exception 'Access denied';end if;
   if not found then raise exception 'Invalid transition';end if;
   if op='reverse_cash' and finvas_private.cash_available(t,null)<0 then raise exception 'Insufficient cash in hand';end if;
 end if;
 return jsonb_build_object('id',entry);
end $$;
create or replace function finvas_private.workspace_command(t uuid,op text,b jsonb,request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=finvas_private.actor(); r text; m uuid; day date; prior finvas_private.commands; result jsonb;
begin
 if a is null or op is null or request is null or jsonb_typeof(b) is distinct from 'object' or pg_column_size(b)>250000 then raise exception 'Access denied';end if;
 if t is null then
  if not finvas_private.is_owner() then raise exception 'Access denied'; end if;
  r:='platform_owner';
 else
  select (now() at time zone time_zone)::date into strict day from public.tenants where id=t and is_active for update;
  r:=finvas_private.scope(t);
  select id into strict m from public.tenant_memberships where tenant_id=t and profile_id=a and role=r and is_active;
 end if;
 if op='preview' and r='tenant_owner' then return finvas_private.finance(t,op,b,m,r,day);end if;
 perform pg_advisory_xact_lock(hashtextextended(a::text||request::text,0));
 select * into prior from finvas_private.commands where actor=a and request_id=request;
 if found then
  if prior.tenant_id is distinct from t or prior.operation<>op or prior.payload<>b then raise exception 'Invalid retry';end if;
  return prior.result;
 end if;
 if op='export' then
  insert into public.audit_logs(tenant_id,actor_id,action,record_id) values(t,a,'reports.export',request);
  result:='{}';
 elsif op in ('expense','cash_entry','reverse_expense','accept_cash','decline_cash','reverse_cash') then
  result:=finvas_private.record_irrupu(t,op,b,m,r,day);
 elsif op in ('product','draft','approve','cancel','issue','collect','visit','request','reverse','decline') and m is not null then
  result:=finvas_private.finance(t,op,b,m,r,day);
  -- Test the actual net cash outflow inside the same locked transaction, including renewals.
  if op='issue' and b->>'method'='Cash' and finvas_private.cash_available(t,null)<0 then
   raise exception 'Insufficient company cash';
  end if;
 else
  result:=finvas_private.manage(t,op,b,m,r);
 end if;
 insert into finvas_private.commands(actor,request_id,tenant_id,operation,payload,result) values(a,request,t,op,b,result);
 return result;
end $$;

alter function finvas_private.workspace_read(uuid) rename to lending_workspace_read;
revoke execute on function finvas_private.lending_workspace_read(uuid),
 finvas_private.record_irrupu(uuid,text,jsonb,uuid,text,date),finvas_private.cash_available(uuid,uuid)
 from public,anon,authenticated;

create function finvas_private.workspace_read(t uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 base jsonb:=finvas_private.lending_workspace_read(t);
 is_owner boolean:=base->>'role'='tenant_owner';
 m uuid;
begin
 if t is null then return base||jsonb_build_object('expenses','[]'::jsonb,'movements','[]'::jsonb,'intake','[]'::jsonb);end if;
 if not is_owner then m:=(base->>'agent')::uuid;end if;
 return base||(
  with members as materialized (
    select tm.id,case when tm.role='tenant_owner' then 'owner' else tm.id::text end as agent,
      coalesce(tm.staff_name,p.display_name) as label
    from public.tenant_memberships tm join public.profiles p on p.id=tm.profile_id
    where tm.tenant_id=t and (is_owner or tm.id=m)
  ), intake as (
    select s.agent,l.business_date as date,c.method,
     sum(greatest(l.amount,0)) as collected,sum(greatest(-l.amount,0)) as reversed
    from finvas_private.ledger_entries l
    join finvas_private.collections c on c.tenant_id=t and c.id=l.collection_id
    join members s on s.id=c.agent
    where l.tenant_id=t and c.method<>'Renewal'
    group by s.agent,l.business_date,c.method
  )
  select jsonb_build_object(
   'availableCash',finvas_private.cash_available(t,m),
   'intake',coalesce((select jsonb_agg(i) from intake i),'[]'),
   'expenses',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
     'id',x.code,'agent',s.agent,'staffName',s.label,'date',x.business_date,'amount',x.amount,'method',x.method,
     'category',x.category,'note',x.note,'reference',x.reference,'reversedOn',x.reversed_on,'reason',x.reason))
     order by x.created_at desc) from finvas_private.field_expenses x join members s on x.agent=s.id where x.tenant_id=t),'[]'),
   'movements',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
     'id',x.code,'agent',s.agent,'staffName',s.label,'date',x.business_date,'amount',x.amount,'kind',x.kind,
     'reference',x.reference,'status',x.status,'reviewedOn',x.reviewed_on,'reason',x.reason))
     order by x.created_at desc) from finvas_private.cash_movements x join members s on x.agent=s.id where x.tenant_id=t),'[]')
  )
 );
end $$;
revoke all on function finvas_private.workspace_read(uuid) from public,anon,authenticated;
grant execute on function finvas_private.workspace_read(uuid) to authenticated;
create or replace function public.workspace_read(t uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select finvas_private.workspace_read(t)
$$;
commit;
