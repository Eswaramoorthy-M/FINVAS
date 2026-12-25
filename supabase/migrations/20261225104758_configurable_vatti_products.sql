-- Development only. NULL policy identifies historical flat-term products.
begin;
alter table finvas_private.loan_product_versions add column policy jsonb;
alter table finvas_private.loan_product_versions drop constraint loan_product_versions_rules_check,
 add constraint product_rule_version check ((policy is null and rules='development-flat-v1') or (policy is not null and rules='development-vatti-v2'));
alter table finvas_private.loans add column plan jsonb, add column upfront bigint not null default 0,
 add column previous_id uuid, add column payoff bigint not null default 0,
 add column revision int not null default 0, add column deferred_on date,
 add foreign key(tenant_id,previous_id) references finvas_private.loans(tenant_id,id);
create index loan_previous on finvas_private.loans(tenant_id,previous_id) where previous_id is not null;
alter table finvas_private.repayment_installments drop constraint repayment_installments_principal_check,
 add constraint valid_components check(principal>=0 and principal+interest>0);
alter table finvas_private.collections add column previous_plan jsonb, add column posted_revision int,
 add column principal_paid bigint, add column interest_paid bigint, add column mode text,
 drop constraint collections_method_check,
 add constraint collection_method check(method in ('Cash','UPI','Bank transfer','Renewal'));
create table finvas_private.collection_visits (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, loan_id uuid not null,
 actor uuid not null references public.profiles, visited date not null, reason text not null,
 follow_up date, extended boolean not null, created_at timestamptz not null default now(),
 foreign key(tenant_id,loan_id) references finvas_private.loans(tenant_id,id)
);
create index visits_loan on finvas_private.collection_visits(tenant_id,loan_id);
alter table finvas_private.collection_visits enable row level security;
revoke all on finvas_private.collection_visits from public,anon,authenticated;
create trigger audit after insert on finvas_private.collection_visits for each row execute function finvas_private.audit_change();

create function finvas_private.check_policy(p jsonb, freq text) returns void
language plpgsql immutable set search_path='' as $$
declare k text;
begin
 if jsonb_typeof(p) is distinct from 'object' or not (p ?& array['manualSplit','rounding','repayment','ratePeriod','basis','upfront','allocation','partial','advance','settlement','renewal','missed','grace','offset','weekday','monthDay','excluded','holidays','minimum','maximum'])
 or jsonb_strip_nulls(p)<>p or (select count(*) from jsonb_object_keys(p))<>20 then raise exception 'Check product rules';end if;
 foreach k in array array['manualSplit','partial','advance','upfront'] loop
  if jsonb_typeof(p->k)<>'boolean' then raise exception 'Check product rules';end if;
 end loop;
 foreach k in array array['offset','grace','weekday','monthDay','minimum','maximum'] loop
  if jsonb_typeof(p->k)<>'number' or p->>k !~ '^[0-9]+$' then raise exception 'Check product rules';end if;
 end loop;
 if p->>'rounding' not in ('rupee','paise') or p->>'repayment' not in ('installments','interest_only','flexible')
 or p->>'ratePeriod' not in ('term','cycle') or p->>'basis' not in ('flat','reducing')
 or p->>'allocation' not in ('principal','interest') or p->>'settlement' not in ('full','disabled','due_only')
 or p->>'renewal' not in ('disabled','separate','offset') or p->>'missed' not in ('carry','extend')
 or (p->>'offset')::int>365 or (p->>'grace')::int>365
 or (p->>'weekday')::int>(case when freq='Weekly' then 7 else 0 end)
 or (p->>'monthDay')::int>(case when freq='Monthly' then 32 else 0 end)
 or (p->>'minimum')::bigint not between 1 and (p->>'maximum')::bigint or (p->>'maximum')::bigint>99999999900
 or ((p->>'upfront')::boolean and (p->>'basis'<>'flat' or p->>'repayment'<>'installments' or p->>'settlement'='due_only'))
 or (p->>'basis'='reducing' and p->>'ratePeriod'<>'cycle')
 or (p->>'repayment'='flexible' and not (p->>'partial')::boolean)
 or (p->>'renewal'='offset' and p->>'settlement'='disabled')
 or jsonb_typeof(p->'holidays')<>'array' or jsonb_typeof(p->'excluded')<>'array'
 or jsonb_array_length(p->'excluded')>6 or jsonb_array_length(p->'holidays')>366
 or exists(select from jsonb_array_elements(p->'excluded') d where d::text !~ '^[1-7]$')
 or exists(select from jsonb_array_elements_text(p->'holidays') d where d is null or d !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or d::date::text<>d)
 then raise exception 'Check product rules';end if;
end $$;

create function finvas_private.vatti_date(terms finvas_private.loan_product_versions, anchor_date date, n int, prior date)
returns date language plpgsql immutable set search_path='' as $$
declare p jsonb:=terms.policy; wanted int; d date; m date;
begin
 if terms.frequency='Monthly' then
  wanted:=(p->>'monthDay')::int;
  if wanted=0 then wanted:=extract(day from anchor_date);end if;
  m:=date_trunc('month',anchor_date::timestamp)::date;
  if least(m+wanted-1,(m+interval '1 month')::date-1)<anchor_date then m:=(m+interval '1 month')::date;end if;
  m:=(m+make_interval(months=>n))::date;
  d:=least(m+wanted-1,(m+interval '1 month')::date-1);
 elsif terms.frequency='Weekly' then
  wanted:=(p->>'weekday')::int;
  d:=anchor_date+n*7+case when wanted=0 then 0 else (wanted-extract(isodow from anchor_date)::int+7)%7 end;
 else d:=coalesce(prior+terms.step_days,anchor_date);end if;
 d:=greatest(d,prior+1);
 for i in 1..3000 loop
  if not (p->'excluded' @> to_jsonb(extract(isodow from d)::int) or p->'holidays' ? d::text) then return d;end if;
  d:=d+1;
 end loop;
 raise exception 'Check product rules';
end $$;

create function finvas_private.vatti_interest(amount bigint, rate_bps int, policy jsonb)
returns bigint language sql immutable strict set search_path='' as $$
 select case when policy->>'rounding'='rupee' then round(amount::numeric*rate_bps/1000000)::bigint*100
   else round(amount::numeric*rate_bps/10000)::bigint end
$$;
revoke execute on function finvas_private.vatti_interest(bigint,int,jsonb) from public,anon,authenticated;

create function finvas_private.vatti_schedule(terms finvas_private.loan_product_versions, amount bigint, anchor_date date)
returns jsonb language plpgsql immutable set search_path='' as $$
declare p jsonb:=terms.policy; n int:=terms.installments; d date; a bigint; i bigint; opening bigint:=amount;
 flat bigint:=finvas_private.vatti_interest(amount,terms.rate_bps,p); deducted bigint:=0; total bigint:=0; rows_out jsonb:='[]';
begin
 if amount is null or amount not between greatest(n,(p->>'minimum')::bigint) and (p->>'maximum')::bigint then raise exception 'Check amount and date';end if;
 if (p->>'upfront')::boolean then deducted:=flat*case when p->>'ratePeriod'='cycle' then n else 1 end;end if;
 if deducted>=amount then raise exception 'Deduction must be less than principal';end if;
 for j in 1..n loop
  d:=finvas_private.vatti_date(terms,anchor_date,j-1,d);
  a:=case when p->>'repayment'='installments' then amount/n+case when j=n then amount%n else 0 end when j=n then amount else 0 end;
  i:=case when (p->>'upfront')::boolean then 0 when p->>'ratePeriod'='term' then flat/n+case when j=n then flat%n else 0 end
      when p->>'basis'='reducing' then finvas_private.vatti_interest(opening,terms.rate_bps,p) else flat end;
  if i+a=0 then raise exception 'Check product rules';end if;
  opening:=opening-a;total:=total+i;
  rows_out:=rows_out||jsonb_build_object('date',d,'base',a,'fee',i,'paidBase',0,'paidFee',0);
 end loop;
 return jsonb_build_object('interest',total,'upfront',deducted,'rows',rows_out);
end $$;

-- Components are allocated separately; the immutable original installments remain the audit baseline.
create function finvas_private.vatti_collect(l finvas_private.loans, terms finvas_private.loan_product_versions,
 b jsonb, m uuid, owner_access boolean, today date, renewal boolean default false)
returns jsonb language plpgsql set search_path='' as $$
declare
 p jsonb:=terms.policy; mode_name text:=b->>'mode'; amount bigint:=(b->>'amount')::bigint;
 cash_method text:=b->>'method'; ref text:=coalesce(btrim(b->>'reference'),'');
 manual boolean:=mode_name in ('principal','interest','both'); closing boolean:=mode_name='settle';
 wanted bigint:=case when mode_name='both' then (b->>'principal')::bigint when mode_name='principal' then amount else 0 end;
 a bigint; i bigint; avail_a bigint; avail_i bigint; prior_a bigint; prior_i bigint; left_to_pay bigint:=amount;
 base_total bigint:=0; fee_total bigint:=0; opening bigint:=0; balance bigint:=0; total_fee bigint:=0;
 row_data jsonb; new_rows jsonb:='[]'; parts jsonb:='[]'; future boolean; early boolean:=false; j int:=0;
 payment finvas_private.collections; eid uuid; actor_id uuid:=finvas_private.actor();
begin
 if amount is null or amount<=0 or (b->>'date')::date is distinct from today
 or (b->>'revision')::int is distinct from l.revision or mode_name is null or mode_name not in ('principal','interest','both','settle','auto')
 or cash_method is null or (not renewal and cash_method not in ('Cash','UPI','Bank transfer')) or (cash_method<>'Cash' and ref='')
 or (closing and (not owner_access or p->>'settlement'='disabled'))
 or (manual and (not (p->>'partial')::boolean or not (p->>'manualSplit')::boolean)) or wanted is null or (mode_name='both' and (wanted<=0 or wanted>=amount))
 then raise exception 'Payment does not match product rules';end if;
 for row_data in select value from jsonb_array_elements(l.plan) loop
  j:=j+1;
  prior_a:=(row_data->>'paidBase')::bigint;prior_i:=(row_data->>'paidFee')::bigint;
  avail_a:=(row_data->>'base')::bigint-prior_a;avail_i:=(row_data->>'fee')::bigint-prior_i;
  opening:=opening+avail_a;balance:=balance+avail_a+avail_i;
  future:=(row_data->>'date')::date>today;
  if future and avail_a+avail_i>0 then early:=true;end if;
  if future and closing and p->>'settlement'='due_only' then
   row_data:=row_data||jsonb_build_object('fee',prior_i);avail_i:=0;
  end if;
  if future and not closing then
   if not (p->>'advance')::boolean and p->>'repayment'<>'flexible' then avail_a:=0;end if;
   if not (p->>'advance')::boolean or p->>'basis'='reducing' then avail_i:=0;end if;
  end if;
  if manual then
    a:=least(wanted,avail_a);i:=least(left_to_pay-wanted,avail_i);wanted:=wanted-a;
  else
    a:=least(avail_a,greatest(0,left_to_pay-case when p->>'allocation'='interest' then avail_i else 0 end));
    i:=least(left_to_pay-a,avail_i);
  end if;
  if not closing and not (p->>'partial')::boolean and a+i>0 and a+i<>(row_data->>'base')::bigint+(row_data->>'fee')::bigint-prior_a-prior_i
    then raise exception 'Payment does not match product rules';end if;
  base_total:=base_total+a;fee_total:=fee_total+i;left_to_pay:=left_to_pay-a-i;
  if a+i>0 then parts:=parts||jsonb_build_object('n',j,'a',a,'i',i);end if;
  new_rows:=new_rows||(row_data||jsonb_build_object('paidBase',prior_a+a,'paidFee',prior_i+i));
 end loop;
 if balance is distinct from (b->>'expected')::bigint or left_to_pay<>0 then raise exception 'Check amount and date';end if;
 opening:=opening-base_total;balance:=0;
 for j in 0..jsonb_array_length(new_rows)-1 loop
  row_data:=new_rows->j;
  a:=(row_data->>'base')::bigint-(row_data->>'paidBase')::bigint;
  i:=(row_data->>'fee')::bigint;
  if (row_data->>'date')::date>today then
   if not closing and p->>'basis'='reducing' then
    i:=least(i,greatest((row_data->>'paidFee')::bigint,finvas_private.vatti_interest(opening,terms.rate_bps,p)));
    new_rows:=jsonb_set(new_rows,array[j::text,'fee'],to_jsonb(i));
   end if;
   opening:=opening-a;
  end if;
  total_fee:=total_fee+i;balance:=balance+a+i-(row_data->>'paidFee')::bigint;
 end loop;
 if (closing and balance<>0) or (not closing and early and balance=0 and (not owner_access or p->>'settlement'<>'full'))
 then raise exception 'Payment does not match product rules';end if;
 insert into finvas_private.collections(tenant_id,loan_id,agent,collected_on,amount,method,reference,note,receipt,balance,previous_plan,posted_revision,principal_paid,interest_paid,mode)
 values(l.tenant_id,l.id,m,today,amount,cash_method,ref,coalesce(b->>'note',''),finvas_private.code('RC'),balance,l.plan,l.revision+1,base_total,fee_total,mode_name)
 returning * into payment;
 insert into finvas_private.ledger_entries(tenant_id,loan_id,collection_id,kind,amount,actor,business_date)
 values(l.tenant_id,l.id,payment.id,'Payment',amount,actor_id,today) returning id into eid;
 insert into finvas_private.collection_allocations(tenant_id,loan_id,entry_id,installment,principal,interest)
 select l.tenant_id,l.id,eid,x.n,x.a,x.i from jsonb_to_recordset(parts) as x(n int,a bigint,i bigint);
 update finvas_private.loans set plan=new_rows,interest=total_fee,revision=l.revision+1 where id=l.id;
 return jsonb_build_object('id',payment.receipt);
end $$;

alter function finvas_private.finance(uuid,text,jsonb,uuid,text,date) rename to flat_finance;
create function finvas_private.finance(t uuid,op text,b jsonb,member uuid,staff_role text,business_day date)
returns jsonb language plpgsql set search_path='' as $$
declare
 l finvas_private.loans; old_loan finvas_private.loans; terms finvas_private.loan_product_versions; old_terms finvas_private.loan_product_versions;
 payment finvas_private.collections; product finvas_private.loan_products; policy jsonb:=b->'policy'; item text:=b->>'id';
 owner_access boolean:=staff_role='tenant_owner'; actor_id uuid:=finvas_private.actor(); result jsonb; shape jsonb;
 first_date date; prev_date date; row_data jsonb; proposed jsonb:='[]'; j int:=0; k int:=0; eid uuid; old_balance bigint;
 payoff bigint:=0; net bigint; extend boolean; deferred boolean:=false; visit_day date; follow_up date;
begin
 if (select development_lending from finvas_private.configuration) is not true or (b->>'rules') is distinct from (case when b ? 'policy' or b ? 'revision' or op='visit' then 'development-vatti-v2' else 'development-flat-v1' end) then raise exception 'Development lending disabled';end if;
 if not owner_access and op not in ('collect','request','visit') then raise exception 'Access denied';end if;
 if op='product' then
  if policy is null then
   if exists(select from finvas_private.loan_products pr join finvas_private.loan_product_versions v on v.product_id=pr.id and v.version=pr.version
     where pr.tenant_id=t and pr.code=item and v.policy is not null) then raise exception 'Check product rules';end if;
   return finvas_private.flat_finance(t,op,b,member,staff_role,business_day);
  end if;
  perform finvas_private.check_policy(policy,b->>'frequency');
  if (policy->>'maximum')::bigint<(b->>'count')::int or
    (policy->>'repayment'<>'installments' and (b->>'rate')::int=0) or
    ((policy->>'upfront')::boolean and (b->>'rate')::bigint*(case when policy->>'ratePeriod'='cycle' then (b->>'count')::int else 1 end)>=10000)
   then raise exception 'Check product rules';end if;
  if nullif(item,'') is null then
   insert into finvas_private.loan_products(tenant_id,code,version,active) values(t,finvas_private.code('PR'),1,(b->>'active')::boolean) returning * into product;
  else
   update finvas_private.loan_products set version=version+1,active=(b->>'active')::boolean where tenant_id=t and code=item and version=(b->>'version')::int-1 returning * into strict product;
  end if;
  insert into finvas_private.loan_product_versions(tenant_id,product_id,version,name,frequency,step_days,installments,rate_bps,policy,rules)
  values(t,product.id,product.version,finvas_private.field(b,'name'),b->>'frequency',
    case b->>'frequency' when 'Custom' then (b->>'interval')::int when 'Weekly' then 7 else 1 end,
    (b->>'count')::int,(b->>'rate')::int,policy,'development-vatti-v2');
  return jsonb_build_object('id',product.code);
 elsif op in ('draft','preview') then
  select v.* into strict terms from finvas_private.loan_products p join finvas_private.loan_product_versions v
  on (v.tenant_id,v.product_id,v.version)=(p.tenant_id,p.id,p.version)
  where p.tenant_id=t and p.code=b->>'product' and p.active and v.version=(b->>'version')::int;
  if terms.policy is null then
   if b->>'previous' is not null then raise exception 'Check product rules'; end if;
   return finvas_private.flat_finance(t,op,b,member,staff_role,business_day);
  end if;
  first_date:=(b->>'first')::date;
  if first_date is null or first_date<business_day or first_date>date '9000-01-01' then raise exception 'Check amount and date';end if;
  shape:=finvas_private.vatti_schedule(terms,(b->>'principal')::bigint,first_date);
  if b->>'previous' is not null then
   select x.* into strict old_loan from finvas_private.loans x join public.customers c on c.tenant_id=t and c.id=x.customer_id
     where x.tenant_id=t and x.stage='Active' and x.code=b->>'previous' and c.customer_code=b->>'customer' for update of x;
   select * into strict old_terms from finvas_private.loan_product_versions where id=old_loan.version_id;
   select sum((r->>'base')::bigint+(r->>'fee')::bigint-(r->>'paidBase')::bigint-(r->>'paidFee')::bigint) into old_balance from jsonb_array_elements(old_loan.plan) r;
   if old_terms.policy is null or old_terms.policy->>'renewal'='disabled' or coalesce(old_balance,0)<=0 then raise exception 'Check product rules';end if;
   if old_terms.policy->>'renewal'='offset' then
    select sum((r->>'base')::bigint-(r->>'paidBase')::bigint+case when old_terms.policy->>'settlement'='due_only' and (r->>'date')::date>business_day then 0 else (r->>'fee')::bigint-(r->>'paidFee')::bigint end)
    into payoff from jsonb_array_elements(old_loan.plan) r;
   end if;
  end if;
  if (b->>'principal')::bigint<=(shape->>'upfront')::bigint+payoff then raise exception 'Deduction must be less than principal';end if;
  if op='preview' then return shape||jsonb_build_object('payoff',payoff,'rows',
   (select jsonb_agg(r||jsonb_build_object('number',idx,'amount',(r->>'base')::bigint+(r->>'fee')::bigint) order by idx) from jsonb_array_elements(shape->'rows') with ordinality as q(r,idx)));end if;
  if payoff<>coalesce((b->>'payoff')::bigint,0) then raise exception 'Check amount and date';end if;
  insert into finvas_private.loans(tenant_id,code,customer_id,version_id,principal,interest,first_due,stage,plan,upfront,previous_id,payoff)
   values(t,finvas_private.code('LN'),(select id from public.customers where tenant_id=t and customer_code=b->>'customer'),terms.id,(b->>'principal')::bigint,
   (shape->>'interest')::bigint,first_date,'Draft',shape->'rows',(shape->'upfront')::bigint,old_loan.id,payoff) returning * into l;
  return jsonb_build_object('id',l.code);
 end if;
 if op in ('request','reverse','decline') then
  select * into strict payment from finvas_private.collections where tenant_id=t and receipt=item for update;
  if payment.method='Renewal' or (not owner_access and payment.agent<>member) then raise exception 'Access denied';end if;
  select * into strict l from finvas_private.loans where tenant_id=t and id=payment.loan_id for update;
 else
  select * into strict l from finvas_private.loans where tenant_id=t and code=item for update;
 end if;
 if not owner_access and not exists(select from public.customer_assignments a where a.tenant_id=t and a.membership_id=member and a.customer_id=l.customer_id)
 then raise exception 'Access denied';end if;
 if l.plan is null then
  if op='visit' or b->>'method'='Renewal' then raise exception 'Access denied';end if;
  return finvas_private.flat_finance(t,op,b,member,staff_role,business_day);
 end if;
 select * into strict terms from finvas_private.loan_product_versions where id=l.version_id;
 policy:=terms.policy;
 if op in ('approve','cancel','decline','request') then
  if op='request' and exists(
   select from finvas_private.collections c left join finvas_private.corrections k on k.collection_id=c.id
   where c.loan_id=l.id and c.posted_revision>payment.posted_revision and k.status is distinct from 'Reversed')
   then raise exception 'Reverse later activity first';end if;
  return finvas_private.flat_finance(t,op,b,member,staff_role,business_day);
 elsif op='issue' and l.stage='Approved' and l.first_due>=business_day then
  if l.previous_id is not null then
   select * into strict old_loan from finvas_private.loans where tenant_id=t and id=l.previous_id and customer_id=l.customer_id and stage='Active' for update;
   select * into strict old_terms from finvas_private.loan_product_versions where id=old_loan.version_id;
   select sum((r->>'base')::bigint+(r->>'fee')::bigint-(r->>'paidBase')::bigint-(r->>'paidFee')::bigint) into old_balance from jsonb_array_elements(old_loan.plan) r;
   if old_balance<=0 or exists(select from finvas_private.corrections where loan_id=old_loan.id and status='Requested') then raise exception 'Check amount and date';end if;
   if l.payoff>0 then
    perform finvas_private.vatti_collect(old_loan,old_terms,jsonb_build_object('date',business_day,'amount',l.payoff,'expected',old_balance,'mode','settle','revision',old_loan.revision,'method','Renewal','reference',l.code),member,true,business_day,true);
   end if;
  end if;
  net:=l.principal-l.upfront-l.payoff;
  insert into finvas_private.disbursements(tenant_id,loan_id,principal,issued,method,reference,actor)
   values(t,l.id,net,business_day,b->>'method',finvas_private.field(b,'reference'),actor_id);
  insert into finvas_private.repayment_installments(tenant_id,loan_id,number,due_date,principal,interest)
   select t,l.id,idx,(r->>'date')::date,(r->>'base')::bigint,(r->>'fee')::bigint from jsonb_array_elements(l.plan) with ordinality as q(r,idx);
  insert into finvas_private.ledger_entries(tenant_id,loan_id,kind,amount,actor,business_date)
   values(t,l.id,'Disbursement',-net,actor_id,business_day);
  update finvas_private.loans set stage='Active' where id=l.id;
  return jsonb_build_object('id',l.code);
 elsif l.stage<>'Active' then raise exception 'Invalid transition';
 elsif op='collect' then
  if exists(select from finvas_private.corrections where loan_id=l.id and status='Requested') then raise exception 'Review the pending correction first';end if;
  return finvas_private.vatti_collect(l,terms,b,member,owner_access,business_day);
 elsif op='reverse' then
  if exists(select from finvas_private.collections c left join finvas_private.corrections k on k.collection_id=c.id
   where c.loan_id=l.id and c.posted_revision>payment.posted_revision and k.status is distinct from 'Reversed')
   then raise exception 'Reverse later activity first';end if;
  update finvas_private.corrections set reviewed_by=actor_id,reviewed_at=now(),status='Reversed'
   where tenant_id=t and collection_id=payment.id and status='Requested';
  if not found then raise exception 'Invalid transition';end if;
  insert into finvas_private.ledger_entries(tenant_id,loan_id,collection_id,kind,amount,actor,business_date)
   values(t,l.id,payment.id,'Reversal',-payment.amount,actor_id,business_day) returning id into eid;
  insert into finvas_private.collection_allocations(tenant_id,loan_id,entry_id,installment,principal,interest)
   select t,l.id,eid,x.installment,-x.principal,-x.interest from finvas_private.collection_allocations x join finvas_private.ledger_entries e on e.id=x.entry_id where e.collection_id=payment.id and e.kind='Payment';
  -- Preserve later visit dates. The revision always increases, including on reversal.
  select jsonb_agg(r||jsonb_build_object('date',l.plan->(idx::int-1)->'date') order by idx)
  into proposed from jsonb_array_elements(payment.previous_plan) with ordinality q(r,idx);
  update finvas_private.loans set plan=proposed,revision=l.revision+1,
   interest=(select sum((r->>'fee')::bigint) from jsonb_array_elements(payment.previous_plan) r) where id=l.id;
  return jsonb_build_object('id',item);
 end if;

 if op='visit' then
  extend:=coalesce((b->>'extend')::boolean,false);follow_up:=(b->>'followUp')::date;
  if follow_up<business_day or l.revision is distinct from (b->>'revision')::int or
   (extend and (policy->>'missed'<>'extend' or l.deferred_on=business_day or exists(select from finvas_private.corrections where loan_id=l.id and status='Requested')))
   then raise exception 'Check product rules';end if;
  for row_data in select value from jsonb_array_elements(l.plan) loop
   j:=j+1;visit_day:=(row_data->>'date')::date;
   if visit_day<=business_day and (row_data->>'base')::bigint+(row_data->>'fee')::bigint>(row_data->>'paidBase')::bigint+(row_data->>'paidFee')::bigint then deferred:=true;end if;
   if deferred and extend then
    if j<terms.installments then prev_date:=(l.plan->j->>'date')::date;
    else
     select count(*) into k from finvas_private.collection_visits where loan_id=l.id and extended;
     prev_date:=finvas_private.vatti_date(terms,l.first_due,j+k,visit_day);
    end if;
    row_data:=row_data||jsonb_build_object('date',prev_date);
   end if;
   proposed:=proposed||row_data;
  end loop;
  if not deferred then raise exception 'No installment due';end if;
  if extend then update finvas_private.loans set plan=proposed,deferred_on=business_day,revision=l.revision+1 where id=l.id;end if;
  insert into finvas_private.collection_visits(tenant_id,loan_id,actor,visited,reason,follow_up,extended)
   values(t,l.id,actor_id,business_day,finvas_private.field(b,'reason'),follow_up,extend);
  return jsonb_build_object('id',item);
 end if;
 raise exception 'Invalid transition';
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
 elsif op in ('product','draft','approve','cancel','issue','collect','visit','request','reverse','decline') and m is not null then
  result:=finvas_private.finance(t,op,b,m,r,day);
 else
  result:=finvas_private.manage(t,op,b,m,r);
 end if;
 insert into finvas_private.commands(actor,request_id,tenant_id,operation,payload,result) values(a,request,t,op,b,result);
 return result;
end $$;

create or replace function finvas_private.workspace_read(t uuid) returns jsonb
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
   jsonb_build_object('id',p.code,'name',v.name,'frequency',v.frequency,'interval',v.step_days,'count',v.installments,'rate',v.rate_bps,'version',v.version,'active',p.active,'policy',v.policy) as terms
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
   case when is_global then (select coalesce(sum(amount),0) from finvas_private.ledger_entries where tenant_id=c.id and business_date>=day-29 and kind<>'Disbursement' and not exists(select from finvas_private.collections x where x.id=collection_id and x.method='Renewal')) else 0 end as collected
   from public.tenants c left join lateral (select * from staff s where s.tenant_id=c.id and s.role='tenant_owner' order by s.pending desc, s.id limit 1) o on true
   where is_global or c.id=t
 ), payments as (
  select c.receipt as id,l.code as loan,case when tm.role='tenant_owner' then 'owner' else tm.id::text end as agent,
   coalesce(c.principal_paid,parts.a) as "principalPaid",coalesce(c.interest_paid,parts.i) as "interestPaid",c.mode,c.amount,c.collected_on as date,c.method,c.reference,c.note,c.balance,coalesce(k.status,'Posted') as status,k.reason,
   case when k.status='Reversed' then (k.reviewed_at at time zone tn.time_zone)::date end as "reversedOn",
   coalesce(tm.staff_name,prof.display_name) as "collectorName"
   from finvas_private.collections c join visible_loans l on l.id=c.loan_id
   join public.tenant_memberships tm on tm.id=c.agent join public.profiles prof on prof.id=tm.profile_id
   join public.tenants tn on tn.id=c.tenant_id
   left join finvas_private.corrections k on k.tenant_id=c.tenant_id and k.collection_id=c.id and k.loan_id=l.id
   left join lateral (
    select sum(a.principal) as a,sum(a.interest) as i from finvas_private.ledger_entries e join finvas_private.collection_allocations a on a.entry_id=e.id and a.tenant_id=e.tenant_id and a.loan_id=e.loan_id
    where e.tenant_id=t and e.collection_id=c.id and e.kind='Payment' and c.principal_paid is null
   ) parts on true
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
 'products',coalesce((select jsonb_agg(jsonb_strip_nulls(terms) order by terms->>'name') from plans where current_plan and is_owner),'[]'),
 'loans',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',l.code,'customer',l.customer_code,'terms',l.terms,'principal',l.principal,'first',l.first_due,'stage',l.stage,'issued',l.issued,'method',l.method,'ref',l.reference,'received',l.received,
 'upfront',l.upfront,'revision',case when l.plan is not null then l.revision end,'payoff',l.payoff,'previous',(select code from finvas_private.loans x where x.id=l.previous_id),
 'visits',(select jsonb_agg(jsonb_build_object('date',v.visited,'reason',v.reason,'followUp',v.follow_up,'extended',v.extended) order by v.created_at desc) from finvas_private.collection_visits v where v.loan_id=l.id and v.tenant_id=t),
 'installments',coalesce(l.plan,(select jsonb_agg(jsonb_build_object('date',i.due_date,'base',i.principal,'fee',i.interest) order by i.number) from finvas_private.repayment_installments i where i.tenant_id=t and i.loan_id=l.id)))) order by l.created_at desc) from visible_loans l),'[]'),
 'payments',coalesce((select jsonb_agg(jsonb_strip_nulls(to_jsonb(p)) order by p.date desc, length(p.id) desc,p.id desc) from payments p),'[]'),
 'events',coalesce((select jsonb_agg(e order by e.at desc) from logs e),'[]'))
 );
end $$;

-- Keep privileged implementations out of the API schema.

revoke all on function finvas_private.check_policy(jsonb,text),
 finvas_private.vatti_date(finvas_private.loan_product_versions,date,int,date),
 finvas_private.vatti_schedule(finvas_private.loan_product_versions,bigint,date),
 finvas_private.vatti_collect(finvas_private.loans,finvas_private.loan_product_versions,jsonb,uuid,boolean,date,boolean),
 finvas_private.finance(uuid,text,jsonb,uuid,text,date) from public,anon,authenticated;
commit;
