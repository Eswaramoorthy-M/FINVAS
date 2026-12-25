begin;
create index identities_by_subject on public.auth_identities(subject);
create index assignments_by_member_role on public.customer_assignments(tenant_id, membership_id, role);
drop index public.assignments_by_member;
commit;
