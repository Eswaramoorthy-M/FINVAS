begin;
-- Private operational data. Only scoped functions are reachable by signed-in users.
alter table public.tenants add column city text not null default '', add column branch text not null default '',
 add column phone text not null default '', add column receipt_message text not null default '';
alter table public.customers add column phone text not null default '', add column area text not null default '';
alter table public.tenant_memberships add column staff_name text;
alter table public.tenant_memberships add unique(tenant_id,id);
create unique index one_collector_per_customer on public.customer_assignments(tenant_id,customer_id);
create table finvas_private.configuration (
 singleton boolean primary key default true check(singleton), brand text not null default 'FinVas',
 development_lending boolean not null default false
);
insert into finvas_private.configuration default values;
create table finvas_private.invitations(
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants,
 role text not null check(role in ('tenant_owner','collection_admin')), email text not null, staff_name text not null,
 issuer uuid not null references public.profiles, created_at timestamptz not null default now(),
 last_attempt timestamptz, accepted_at timestamptz, cancelled_at timestamptz,
 check(email=lower(trim(email)) and length(email)<=254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$')
);
create unique index invitation_pending on finvas_private.invitations(tenant_id,email) where cancelled_at is null and accepted_at is null;
create unique index pending_owner on finvas_private.invitations(tenant_id) where role='tenant_owner' and cancelled_at is null and accepted_at is null;
create index invite_by_address on finvas_private.invitations(email);
create table finvas_private.commands(
 actor uuid not null references public.profiles, request_id uuid not null, tenant_id uuid references public.tenants,
 operation text not null, payload jsonb not null, result jsonb not null, created_at timestamptz not null default now(),
 primary key(actor,request_id)
);
create table finvas_private.loan_products(
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants,
 code text not null, version int not null check(version>0), active boolean not null, created_at timestamptz not null default now(),
 unique(tenant_id,id), unique(tenant_id,code)
);
create table finvas_private.loan_product_versions(
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, product_id uuid not null,
 version int not null, name text not null, frequency text not null check(frequency in ('Daily','Weekly','Monthly','Custom')),
 step_days int not null check(step_days between 1 and 365), installments int not null check(installments between 1 and 365),
 rate_bps int not null check(rate_bps between 0 and 99999), created_at timestamptz not null default now(),
 rules text not null default 'development-flat-v1' check(rules='development-flat-v1'),
 foreign key(tenant_id,product_id) references finvas_private.loan_products(tenant_id,id),
 unique(tenant_id,product_id,version), unique(tenant_id,id)
);
create table finvas_private.loans(
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, customer_id uuid not null, version_id uuid not null,
 code text not null, principal bigint not null check(principal between 1 and 99999999900), interest bigint not null check(interest>=0),
 first_due date not null, stage text not null check(stage in ('Draft','Approved','Active','Cancelled')),
 created_at timestamptz not null default now(), approved_by uuid references public.profiles, approved_at timestamptz,
 foreign key(tenant_id,customer_id) references public.customers(tenant_id,id),
 foreign key(tenant_id,version_id) references finvas_private.loan_product_versions(tenant_id,id),
 unique(tenant_id,id),unique(tenant_id,code)
);
create index loans_by_customer on finvas_private.loans(tenant_id,customer_id);
create table finvas_private.disbursements(
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, loan_id uuid not null,
 principal bigint not null, issued date not null, method text not null check(method in ('Cash','Bank transfer','UPI')),
 reference text not null, actor uuid not null references public.profiles, created_at timestamptz not null default now(),
 foreign key(tenant_id,loan_id) references finvas_private.loans(tenant_id,id), unique(tenant_id,loan_id)
);
create table finvas_private.repayment_installments(
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, loan_id uuid not null,
 number int not null, due_date date not null, principal bigint not null check(principal>0), interest bigint not null check(interest>=0),
 foreign key(tenant_id,loan_id) references finvas_private.loans(tenant_id,id),unique(tenant_id,loan_id,number)
);
create table finvas_private.collections(
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null,loan_id uuid not null,
 agent uuid not null, collected_on date not null,amount bigint not null check(amount>0),
 method text not null check(method in ('Cash','Bank transfer','UPI')), reference text not null, note text not null,
 receipt text not null, balance bigint not null check(balance>=0), created_at timestamptz not null default now(),
 foreign key(tenant_id,agent) references public.tenant_memberships(tenant_id,id),
 foreign key(tenant_id,loan_id) references finvas_private.loans(tenant_id,id),
 unique(tenant_id,loan_id,id),unique(tenant_id,receipt)
);
create table finvas_private.corrections(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null,loan_id uuid not null,collection_id uuid not null,
 reason text not null, requested_by uuid not null references public.profiles, created_at timestamptz not null default now(),
 status text not null check(status in ('Requested','Reversed','Declined')),reviewed_by uuid references public.profiles,reviewed_at timestamptz,
 foreign key(tenant_id,loan_id,collection_id) references finvas_private.collections(tenant_id,loan_id,id),unique(tenant_id,loan_id,collection_id)
);
create table finvas_private.ledger_entries(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null, loan_id uuid not null, collection_id uuid,
 kind text not null check(kind in ('Disbursement','Payment','Reversal')),amount bigint not null,
 actor uuid not null references public.profiles,business_date date not null, created_at timestamptz not null default now(),
 foreign key(tenant_id,loan_id) references finvas_private.loans(tenant_id,id),
 foreign key(tenant_id,loan_id,collection_id) references finvas_private.collections(tenant_id,loan_id,id),
 unique nulls not distinct(tenant_id,loan_id,collection_id,kind),unique(tenant_id,loan_id,id),
 check((kind='Disbursement' and collection_id is null and amount<0) or (collection_id is not null and ((kind='Payment' and amount>0) or (kind='Reversal' and amount<0))))
);
create table finvas_private.collection_allocations(
 tenant_id uuid not null, loan_id uuid not null,entry_id uuid not null, installment int not null,
 principal bigint not null,interest bigint not null,
 foreign key(tenant_id,loan_id,entry_id) references finvas_private.ledger_entries(tenant_id,loan_id,id),
 foreign key(tenant_id,loan_id,installment) references finvas_private.repayment_installments(tenant_id,loan_id,number),
 primary key(tenant_id,loan_id,entry_id,installment)
);
create sequence finvas_private.record_number start 1001;
do $$
declare tab text;
begin
 foreach tab in array array['invitations','configuration','commands','loan_products','loan_product_versions','loans','disbursements','repayment_installments','collections','corrections','ledger_entries','collection_allocations']
 loop
  execute format('alter table finvas_private.%I enable row level security',tab);
  execute format('revoke all on finvas_private.%I from public,anon,authenticated',tab);
  if tab in ('invitations','loan_products','loan_product_versions','loans','disbursements','collections','corrections','ledger_entries') then
   execute format('create trigger audit after insert or update on finvas_private.%I for each row execute function finvas_private.audit_change()',tab);
  end if;
 end loop;
end $$;

create function finvas_private.field(body jsonb,k text) returns text language plpgsql immutable set search_path='' as $$
declare v text:=btrim(body->>k);
begin
 if v is null or length(v) not between 1 and 254 or v !~ '[^[:space:]]' then raise exception 'Invalid field %',k; end if;
 return v;
end $$;
create function finvas_private.code(prefix text) returns text language sql volatile set search_path='' as $$
 select prefix||'-'||nextval('finvas_private.record_number')::text
$$;
-- A verified email and a still-valid invitation are both required. An invitation
-- never grants platform access or implicitly promotes an existing membership.
create function finvas_private.claim_invitations() returns int language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); address text; profile uuid; invitation record; n int:=0;
begin
 select lower(email) into address from auth.users where id=who and email_confirmed_at is not null and deleted_at is null and not is_anonymous;
 if address is null then return 0; end if;
 select profile_id into profile from public.auth_identities where provider='supabase' and subject=who;
 if profile is not null and (finvas_private.actor() is null or finvas_private.is_owner()) then return 0; end if;
 for invitation in select i.* from finvas_private.invitations i join public.tenants t on t.id=i.tenant_id
  where i.email=address and t.is_active and i.cancelled_at is null and i.accepted_at is null and i.created_at>now()-interval '7 days'
  and exists(select 1 from public.profiles p where p.id=i.issuer and p.is_active)
  and ((i.role='tenant_owner' and exists(select 1 from public.platform_roles r where r.profile_id=i.issuer and r.is_active))
    or (i.role='collection_admin' and exists(select 1 from public.tenant_memberships m where m.tenant_id=i.tenant_id and m.profile_id=i.issuer and m.role='tenant_owner' and m.is_active)))
  order by i.tenant_id for update of i
 loop
  if exists(select 1 from public.tenant_memberships m where m.tenant_id=invitation.tenant_id and m.profile_id=profile) then continue; end if;
  if profile is null then
   insert into public.profiles(display_name) values(invitation.staff_name) returning id into profile;
   insert into public.auth_identities(profile_id,subject) values(profile,who);
  end if;
  if invitation.role='tenant_owner' then
   update public.tenant_memberships set is_active=false where tenant_id=invitation.tenant_id and role='tenant_owner' and is_active;
  end if;
  insert into public.tenant_memberships(id,tenant_id,profile_id,role,staff_name)
    values(invitation.id,invitation.tenant_id,profile,invitation.role,invitation.staff_name);
  update finvas_private.invitations set accepted_at=now() where id=invitation.id;
  n:=n+1;
 end loop;
 return n;
end $$;

-- Limit the email sender to an invitation made by the same authorized staff member.
create function finvas_private.invitation_address(ticket uuid) returns text language plpgsql security definer set search_path='' as $$
declare address text;
begin
 update finvas_private.invitations i set last_attempt=now()
 where id=ticket and issuer=finvas_private.actor() and accepted_at is null and cancelled_at is null
 and created_at>now()-interval '7 days' and (last_attempt is null or last_attempt<now()-interval '1 minute')
 and exists(select 1 from public.tenants t where t.id=i.tenant_id and t.is_active)
 and ((role='tenant_owner' and finvas_private.is_owner()) or (role='collection_admin' and finvas_private.scope(tenant_id)='tenant_owner'))
 returning email into address;
 if address is null then raise exception 'Unavailable invitation'; end if;
 return address;
end $$;

-- All amounts are integer paise. Only development-flat-v1 is implemented.
create function finvas_private.schedule_rows(start_date date, base bigint, fee bigint, terms finvas_private.loan_product_versions)
returns table(number int,due_date date,principal bigint,interest bigint)
language sql stable set search_path='' as $$
 select n,case when terms.frequency='Monthly' then (start_date+make_interval(months=>n-1))::date
  else start_date+(n-1)*terms.step_days end,
 base/terms.installments+case when n=terms.installments then base%terms.installments else 0 end,
 fee/terms.installments+case when n=terms.installments then fee%terms.installments else 0 end
 from generate_series(1,terms.installments) n
$$;

-- Allocate the difference between two cumulative paid positions. For a
-- reversal, later receipts roll forward into the earliest unpaid installments.
create function finvas_private.allocate(t uuid,l uuid,entry uuid,prior bigint,after_payment bigint)
returns void language plpgsql set search_path='' as $$
begin
 insert into finvas_private.collection_allocations(tenant_id,loan_id,entry_id,installment,principal,interest)
 select t,l,entry,number,principal_delta,interest_delta from (
  select number,least(principal,greatest(0,after_payment-start_at))-least(principal,greatest(0,prior-start_at)) as principal_delta,
  least(interest,greatest(0,after_payment-start_at-principal))-least(interest,greatest(0,prior-start_at-principal)) as interest_delta
  from (select *, (sum(principal+interest) over(order by number)-principal-interest)::bigint as start_at
    from finvas_private.repayment_installments where tenant_id=t and loan_id=l) as schedule
 ) as delta where principal_delta<>0 or interest_delta<>0;
 if (select coalesce(sum(principal+interest),0) from finvas_private.collection_allocations where entry_id=entry and tenant_id=t and loan_id=l)<>after_payment-prior then
  raise exception 'Allocation mismatch';
 end if;
end $$;

create function finvas_private.finance(t uuid,op text,b jsonb,member uuid,staff_role text,business_day date)
returns jsonb language plpgsql set search_path='' as $$
declare
 actor_id uuid:=finvas_private.actor(); item text:=b->>'id'; product finvas_private.loan_products;
 terms finvas_private.loan_product_versions; loan finvas_private.loans; payment finvas_private.collections;
 customer uuid; amount_paid bigint; prior bigint; due bigint; posted date; entry uuid; first_date date; charge bigint;
 method_name text:=b->>'method'; reference_text text:=coalesce(btrim(b->>'reference'),''); kind text; status_name text;
begin
 if not (select development_lending from finvas_private.configuration) or (b->>'rules') is distinct from 'development-flat-v1' then raise exception 'Development lending disabled'; end if;
 if staff_role is distinct from 'tenant_owner' and op not in ('collect','request') then raise exception 'Access denied'; end if;
 if op='product' then
  if nullif(item,'') is null then
   insert into finvas_private.loan_products(tenant_id,code,version,active) values(t,finvas_private.code('PR'),1,(b->>'active')::boolean) returning * into product;
  else
   update finvas_private.loan_products set version=version+1, active=(b->>'active')::boolean
    where tenant_id=t and code=item and version=(b->>'version')::int-1 returning * into strict product;
  end if;
  insert into finvas_private.loan_product_versions(tenant_id,product_id,version,name,frequency,step_days,installments,rate_bps)
   values(t,product.id,product.version,finvas_private.field(b,'name'),b->>'frequency',
    case b->>'frequency' when 'Custom' then (b->>'interval')::int when 'Weekly' then 7 else 1 end,
    (b->>'count')::int,(b->>'rate')::int);
  return jsonb_build_object('id',product.code);
 elsif op in ('draft','preview') then
  select v.* into strict terms from finvas_private.loan_products p join finvas_private.loan_product_versions v
    on (v.tenant_id,v.product_id,v.version)=(p.tenant_id,p.id,p.version)
    where p.tenant_id=t and p.code=b->>'product' and p.active and v.version=(b->>'version')::int;
  first_date:=(b->>'first')::date;
  amount_paid:=(b->>'principal')::bigint;
  if first_date is null or first_date<business_day or first_date>date '9000-01-01' or amount_paid is null or amount_paid not between terms.installments and 99999999900 then raise exception 'Check amount and date'; end if;
  charge:=round(amount_paid::numeric*terms.rate_bps/10000)::bigint;
  if op='preview' then
   return jsonb_build_object('interest',charge,'rows',(select jsonb_agg(jsonb_build_object('number',number,'date',due_date,'base',principal,'fee',interest,'amount',principal+interest) order by number)
    from finvas_private.schedule_rows(first_date,amount_paid,charge,terms)));
  end if;
  select id into strict customer from public.customers where tenant_id=t and customer_code=b->>'customer';
  insert into finvas_private.loans(tenant_id,code,customer_id,version_id,principal,interest,first_due,stage)
   values(t,finvas_private.code('LN'),customer,terms.id,amount_paid,charge,first_date,'Draft') returning * into loan;
  return jsonb_build_object('id',loan.code);
 end if;

 if op in ('request','reverse','decline') then
  select * into strict payment from finvas_private.collections where tenant_id=t and receipt=item for update;
  if staff_role='collection_admin' and payment.agent<>member then raise exception 'Access denied'; end if;
  select * into strict loan from finvas_private.loans where tenant_id=t and id=payment.loan_id for update;
 else
  select * into strict loan from finvas_private.loans where tenant_id=t and code=item for update;
 end if;
 if staff_role='collection_admin' and not exists(select 1 from public.customer_assignments a
  where a.tenant_id=t and a.membership_id=member and a.customer_id=loan.customer_id) then raise exception 'Access denied'; end if;
 if op='approve' and loan.stage='Draft' and loan.first_due>=business_day then
  update finvas_private.loans set stage='Approved',approved_by=actor_id,approved_at=now() where id=loan.id;
 elsif op='cancel' and loan.stage in ('Approved','Draft') then
  update finvas_private.loans set stage='Cancelled' where id=loan.id;
 elsif op='issue' and loan.stage='Approved' and loan.first_due>=business_day then
  select * into strict terms from finvas_private.loan_product_versions where tenant_id=t and id=loan.version_id;
  insert into finvas_private.disbursements(tenant_id,loan_id,principal,issued,method,reference,actor)
   values(t,loan.id,loan.principal,business_day,method_name,finvas_private.field(b,'reference'),actor_id);
  insert into finvas_private.repayment_installments(tenant_id,loan_id,number,due_date,principal,interest)
   select t,loan.id,r.* from finvas_private.schedule_rows(loan.first_due,loan.principal,loan.interest,terms) r;
  insert into finvas_private.ledger_entries(tenant_id,loan_id,kind,amount,actor,business_date)
   values(t,loan.id,'Disbursement',-loan.principal,actor_id,business_day);
  update finvas_private.loans set stage='Active' where id=loan.id;
 elsif loan.stage='Active' and op in ('collect','request','reverse','decline') then
  select coalesce(sum(amount),0) into prior from finvas_private.ledger_entries e where e.tenant_id=t and e.loan_id=loan.id and e.kind<>'Disbursement';
  due:=loan.principal+loan.interest-prior;
  if op='collect' then
   posted:=(b->>'date')::date;amount_paid:=(b->>'amount')::bigint;
   if amount_paid is null or amount_paid<=0 or amount_paid>due or posted is null or posted>business_day or
     posted<(select issued from finvas_private.disbursements where tenant_id=t and loan_id=loan.id)
     or due is distinct from (b->>'expected')::bigint or (method_name<>'Cash' and reference_text='')
     then raise exception 'Check amount and date';end if;
   insert into finvas_private.collections(tenant_id,loan_id,agent,collected_on,amount,method,reference,note,receipt,balance)
    values(t,loan.id,member,posted,amount_paid,method_name,reference_text,coalesce(b->>'note',''),finvas_private.code('RC'),due-amount_paid) returning * into payment;
   kind:='Payment';
  elsif op='request' then
   insert into finvas_private.corrections(tenant_id,loan_id,collection_id,reason,requested_by,status)
    values(t,loan.id,payment.id,finvas_private.field(b,'reason'),actor_id,'Requested');
  else
   status_name:=case op when 'reverse' then 'Reversed' else 'Declined' end;
   update finvas_private.corrections set reviewed_by=actor_id,reviewed_at=now(),status=status_name
    where tenant_id=t and loan_id=loan.id and collection_id=payment.id and status='Requested';
   if not found then raise exception 'Check correction';end if;
   if op='reverse' then
    kind:='Reversal';posted:=business_day;amount_paid:=-payment.amount;
   end if;
  end if;
  if kind is not null then
   insert into finvas_private.ledger_entries(tenant_id,loan_id,collection_id,kind,amount,actor,business_date)
    values(t,loan.id,payment.id,kind,amount_paid,actor_id,posted) returning id into entry;
   perform finvas_private.allocate(t,loan.id,entry,prior,prior+amount_paid);
  end if;
  return jsonb_build_object('id',payment.receipt);
 else raise exception 'Invalid transition';
 end if;
 return jsonb_build_object('id',loan.code);
end $$;

create function finvas_private.manage(t uuid,op text,b jsonb,member uuid,staff_role text)
returns jsonb language plpgsql set search_path='' as $$
declare a uuid:=finvas_private.actor(); item text:=b->>'id'; cid uuid; assigned uuid; selected uuid; who uuid; raw_email text;
 target_role text; name_text text; ticket uuid; result jsonb:='{}'; previous uuid;
begin
 if staff_role='platform_owner' then
  if op='company' then
   if item is null then
    insert into public.tenants(name,city) values(finvas_private.field(b,'name'),finvas_private.field(b,'city')) returning id into t;
    result:=jsonb_build_object('id',t);
    if nullif(b->>'email','') is not null then target_role:='tenant_owner'; end if;
   else
    update public.tenants set name=finvas_private.field(b,'name'), city=finvas_private.field(b,'city') where id=item::uuid;
    if not found then raise exception 'Unknown company';end if;
   end if;
  elsif op='company_status' then
   update public.tenants set is_active=(b->>'active')::boolean where id=item::uuid;
   if not found then raise exception 'Unknown company';end if;
  elsif op='owner' then
   t:=item::uuid;target_role:='tenant_owner';
  elsif op='settings' then
   update finvas_private.configuration set brand=finvas_private.field(b,'platform');
   insert into public.audit_logs(actor_id,action,record_id) values(a,'platform.settings',a);
  else raise exception 'Access denied';end if;
 elsif op='customer' then
  assigned:=case when staff_role='collection_admin' then member else nullif(b->>'agent','')::uuid end;
  if assigned is not null and not exists(select 1 from public.tenant_memberships m where m.tenant_id=t and m.id=assigned and m.role='collection_admin' and m.is_active)
   then raise exception 'Inactive collector';end if;
  if (finvas_private.field(b,'phone')) !~ '^[0-9]{10}$' then raise exception 'Invalid phone';end if;
  if item is null then
   insert into public.customers(tenant_id,customer_code,full_name,phone,area,email)
    values(t,finvas_private.code('CU'),finvas_private.field(b,'name'),b->>'phone',finvas_private.field(b,'area'),nullif(b->>'email',''))
    returning id,customer_code into cid,item;
  else
   select id into strict cid from public.customers where tenant_id=t and customer_code=item for update;
   if staff_role='collection_admin' and not exists(select 1 from public.customer_assignments where tenant_id=t and customer_id=cid and membership_id=member)
    then raise exception 'Access denied';end if;
   update public.customers set full_name=finvas_private.field(b,'name'),phone=b->>'phone',area=finvas_private.field(b,'area'),email=nullif(b->>'email','') where id=cid;
  end if;
  if assigned is null then delete from public.customer_assignments where tenant_id=t and customer_id=cid;
  else insert into public.customer_assignments(tenant_id,customer_id,membership_id) values(t,cid,assigned)
    on conflict (tenant_id,customer_id) do update set membership_id=excluded.membership_id where customer_assignments.membership_id<>excluded.membership_id;
  end if;
  result:=jsonb_build_object('id',item);
 elsif staff_role='tenant_owner' then
  if op='settings' then
   if finvas_private.field(b,'phone') !~ '^[0-9]{10}$' then raise exception 'Invalid phone'; end if;
   update public.tenants set branch=finvas_private.field(b,'branch'),phone=b->>'phone',receipt_message=finvas_private.field(b,'receipt') where id=t;
  elsif op='staff' and (item is null or exists(select 1 from finvas_private.invitations where tenant_id=t and role='collection_admin' and id=item::uuid and cancelled_at is null and accepted_at is null)) then
   target_role:='collection_admin';
   if item is not null then previous:=item::uuid;end if;
  elsif op in ('staff','staff_status','assign') then
   select m.id,m.profile_id into strict selected,who from public.tenant_memberships m where m.tenant_id=t and m.id=item::uuid and m.role='collection_admin' for update;
   if op='staff_status' then
    update public.tenant_memberships set is_active=(b->>'active')::boolean where id=selected;
   elsif op='staff' then
    update public.tenant_memberships set staff_name=finvas_private.field(b,'name') where id=selected;
   else
    if not exists(select 1 from public.tenant_memberships where id=selected and is_active) or jsonb_typeof(b->'customers') is distinct from 'array' then raise exception 'Invalid assignment';end if;
    if exists(select 1 from jsonb_array_elements_text(b->'customers') r(code)
        where not exists(select 1 from public.customers c where c.tenant_id=t and c.customer_code=r.code)) then raise exception 'Invalid customer';end if;
    delete from public.customer_assignments x using public.customers c where x.tenant_id=t and x.customer_id=c.id and x.membership_id=selected and not ((b->'customers') ? c.customer_code);
    insert into public.customer_assignments(tenant_id,customer_id,membership_id)
     select t,c.id,selected from public.customers c where c.tenant_id=t and ((b->'customers') ? c.customer_code)
     on conflict (tenant_id,customer_id) do update set membership_id=excluded.membership_id where customer_assignments.membership_id<>excluded.membership_id;
   end if;
  else raise exception 'Access denied';end if;
 else raise exception 'Access denied';end if;

 if target_role is not null then
  perform 1 from public.tenants where id=t and is_active for update;
  if not found then raise exception 'Inactive company';end if;
  raw_email:=lower(finvas_private.field(b,'email'));
  name_text:=finvas_private.field(b,case when target_role='tenant_owner' then 'owner' else 'name' end);
  if length(name_text)>120 then raise exception 'Name too long'; end if;
  if exists(select 1 from auth.users u join public.auth_identities i on i.subject=u.id and i.provider='supabase'
    where lower(u.email)=raw_email and (exists(select 1 from public.platform_roles r where r.profile_id=i.profile_id)
    or exists(select 1 from public.tenant_memberships m where m.profile_id=i.profile_id and m.tenant_id=t)))
   then raise exception 'Email already in use';end if;
  if exists(select 1 from finvas_private.invitations i where i.tenant_id=t and i.role=target_role and (i.email=raw_email or i.id=previous)
    and i.accepted_at is null and i.cancelled_at is null and i.last_attempt>now()-interval '1 minute') then raise exception 'Please wait before resending';end if;
  update finvas_private.invitations set cancelled_at=now() where tenant_id=t and role=target_role and accepted_at is null and cancelled_at is null
    and (target_role='tenant_owner' or id=previous);
  insert into finvas_private.invitations(tenant_id,role,staff_name,email,issuer)
   values(t,target_role,name_text,raw_email,a) returning id into ticket;
  result:=result||jsonb_build_object('invitation',ticket);
 end if;
 return result;
end $$;

-- A command never accepts the actor or role from the client. Lock the tenant
-- before resolving membership so assignments cannot change during posting.
create function finvas_private.workspace_command(t uuid,op text,b jsonb,request uuid)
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
 elsif op in ('product','draft','approve','cancel','issue','collect','request','reverse','decline') and m is not null then
  result:=finvas_private.finance(t,op,b,m,r,day);
 else
  result:=finvas_private.manage(t,op,b,m,r);
 end if;
 insert into finvas_private.commands(actor,request_id,tenant_id,operation,payload,result) values(a,request,t,op,b,result);
 return result;
end $$;

create function finvas_private.workspace_read(t uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a uuid:=finvas_private.actor(); r text; m uuid; is_global boolean:=t is null; is_owner boolean; day date;
begin
 if a is null then raise exception 'Access denied';end if;
 if is_global then
  if not finvas_private.is_owner() then raise exception 'Access denied'; end if;
  r:='platform_owner';day:=(now() at time zone 'Asia/Kolkata')::date;
 else
  r:=finvas_private.scope(t);
  select id into strict m from public.tenant_memberships where tenant_id=t and profile_id=a and role=r and is_active;
  select (now() at time zone time_zone)::date into strict day from public.tenants where id=t and is_active;
 end if;
 is_owner:=r='tenant_owner';
 return (
 with visible_customers as materialized (
  select c.*,x.membership_id from public.customers c left join public.customer_assignments x on x.tenant_id=t and x.customer_id=c.id
   where c.tenant_id=t and (is_owner or x.membership_id=m)
 ), plans as (
  select v.id,p.version=v.version as current_plan,
   jsonb_build_object('id',p.code,'name',v.name,'frequency',v.frequency,'interval',v.step_days,'count',v.installments,'rate',v.rate_bps,'version',v.version,'active',p.active) as terms
  from finvas_private.loan_product_versions v join finvas_private.loan_products p on p.tenant_id=v.tenant_id and p.id=v.product_id
  where v.tenant_id=t
 ), balances as (
  select l.tenant_id,l.id,l.principal+l.interest-coalesce(sum(e.amount) filter(where e.kind<>'Disbursement'),0) as remaining,
   coalesce(sum(e.amount) filter(where e.kind<>'Disbursement'),0) as received
  from finvas_private.loans l left join finvas_private.ledger_entries e on e.tenant_id=l.tenant_id and e.loan_id=l.id
  where l.stage='Active' and (is_global or l.tenant_id=t) group by l.id
 ), visible_loans as materialized (
  select l.*,c.customer_code,v.terms,d.issued,d.method,d.reference,coalesce(s.received,0) as received
   from finvas_private.loans l join visible_customers c on c.id=l.customer_id join plans v on v.id=l.version_id
   left join finvas_private.disbursements d on d.tenant_id=t and d.loan_id=l.id left join balances s on s.id=l.id
   where l.tenant_id=t and (is_owner or l.stage='Active')
 ), staff as (
  select tm.tenant_id,tm.id,tm.role,coalesce(tm.staff_name,p.display_name) as label,u.email,tm.is_active and p.is_active as active,false as pending
  from public.tenant_memberships tm join public.profiles p on p.id=tm.profile_id
  left join public.auth_identities ai on ai.profile_id=p.id and ai.provider='supabase' left join auth.users u on u.id=ai.subject
  where (is_global and tm.role='tenant_owner' or tm.tenant_id=t) and (tm.role='collection_admin' or tm.is_active)
  union all
  select i.tenant_id,i.id,i.role,i.staff_name,i.email,false,true from finvas_private.invitations i
   where (is_global and i.role='tenant_owner' or i.tenant_id=t and is_owner)
   and i.cancelled_at is null and i.accepted_at is null
 ), company_rows as (
  select c.id,c.name,c.city,c.is_active as active,coalesce(o.label,'') as owner,coalesce(o.email,'') as email,coalesce(o.pending,true) as invited,
   case when is_global then (select count(*) from public.customers where tenant_id=c.id) else 0 end as customers,
   case when is_global then (select count(*) from balances where tenant_id=c.id and remaining>0) else 0 end as loans,
   case when is_global then (select coalesce(sum(remaining),0) from balances where tenant_id=c.id) else 0 end as outstanding,
   case when is_global then (select coalesce(sum(amount),0) from finvas_private.ledger_entries where tenant_id=c.id and business_date>=day-29 and kind<>'Disbursement') else 0 end as collected
   from public.tenants c left join lateral (select * from staff s where s.tenant_id=c.id and s.role='tenant_owner' order by s.pending desc, s.id limit 1) o on true
   where is_global or c.id=t
 ), payments as (
  select c.receipt as id,l.code as loan,case when tm.role='tenant_owner' then 'owner' else tm.id::text end as agent,
   c.amount,c.collected_on as date,c.method,c.reference,c.note,c.balance,coalesce(k.status,'Posted') as status,k.reason,
   case when k.status='Reversed' then (k.reviewed_at at time zone tn.time_zone)::date end as "reversedOn",
   coalesce(tm.staff_name,prof.display_name) as "collectorName"
   from finvas_private.collections c join visible_loans l on l.id=c.loan_id
   join public.tenant_memberships tm on tm.id=c.agent join public.profiles prof on prof.id=tm.profile_id
   join public.tenants tn on tn.id=c.tenant_id
   left join finvas_private.corrections k on k.tenant_id=c.tenant_id and k.collection_id=c.id and k.loan_id=l.id
   where c.tenant_id=t and (is_owner or c.agent=m)
 ), logs as (
  select e.created_at as at,coalesce(p.display_name,'System') as actor,e.action,
   coalesce(c.name||' · ','')||e.record_id::text as detail,is_global as platform
  from public.audit_logs e left join public.profiles p on p.id=e.actor_id left join public.tenants c on c.id=e.tenant_id
  where (is_global or (is_owner and e.tenant_id=t))
 )
 select jsonb_build_object('day',day,'agent',case when is_owner or is_global then 'owner' else m::text end,
 'role',r,'development',(select development_lending from finvas_private.configuration),
 'settings',jsonb_build_object('platform',(select brand from finvas_private.configuration),
 'branch',coalesce((select branch from public.tenants where id=t),''),
 'phone',coalesce((select phone from public.tenants where id=t),''),
 'receipt',coalesce((select receipt_message from public.tenants where id=t),'')),
 'companies',coalesce((select jsonb_agg(c order by c.name) from company_rows c),'[]'),
 'staff',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',label,'email',coalesce(email,''),'active',active,'invited',pending) order by label)
  from staff where tenant_id=t and role='collection_admin' and (is_owner or id=m)),'[]'),
 'customers',coalesce((select jsonb_agg(jsonb_build_object('id',customer_code,'name',full_name,'email',coalesce(email,''),'phone',phone,'area',area,'agent',coalesce(membership_id::text,'')) order by created_at desc) from visible_customers),'[]'),
 'products',coalesce((select jsonb_agg(terms order by terms->>'name') from plans where current_plan and is_owner),'[]'),
 'loans',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',l.code,'customer',l.customer_code,'terms',l.terms,'principal',l.principal,'first',l.first_due,'stage',l.stage,'issued',l.issued,'method',l.method,'ref',l.reference,'received',l.received,
 'installments',(select jsonb_agg(jsonb_build_object('date',i.due_date,'base',i.principal,'fee',i.interest) order by i.number) from finvas_private.repayment_installments i where i.tenant_id=t and i.loan_id=l.id))) order by l.created_at desc) from visible_loans l),'[]'),
 'payments',coalesce((select jsonb_agg(jsonb_strip_nulls(to_jsonb(p)) order by p.date desc, length(p.id) desc,p.id desc) from payments p),'[]'),
 'events',coalesce((select jsonb_agg(e order by e.at desc) from logs e),'[]'))
 );
end $$;

-- Keep privileged implementations out of the API schema.
create function public.workspace_read(t uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select finvas_private.workspace_read(t)
$$;
create function public.workspace_command(t uuid,op text,b jsonb,request uuid) returns jsonb language sql security invoker set search_path='' as $$
 select finvas_private.workspace_command(t,op,b,request)
$$;
create function public.claim_invitations() returns int language sql security invoker set search_path='' as $$
 select finvas_private.claim_invitations()
$$;
create function public.invitation_address(ticket uuid) returns text language sql security invoker set search_path='' as $$
 select finvas_private.invitation_address(ticket)
$$;
revoke all on all functions in schema finvas_private from public,anon,authenticated;
grant execute on function finvas_private.actor(),finvas_private.is_owner(),finvas_private.scope(uuid),
 finvas_private.workspace_command(uuid,text,jsonb,uuid),finvas_private.workspace_read(uuid),
 finvas_private.claim_invitations(),finvas_private.invitation_address(uuid) to authenticated;
revoke all on function public.workspace_command(uuid,text,jsonb,uuid),public.workspace_read(uuid),
 public.claim_invitations(),public.invitation_address(uuid) from public,anon,authenticated;
grant execute on function public.workspace_command(uuid,text,jsonb,uuid),public.workspace_read(uuid),
 public.claim_invitations(),public.invitation_address(uuid) to authenticated;
commit;
