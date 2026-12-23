-- A distinct operator-issued recording permit preserves the first test and its receipt.
alter table public.wa_review_tests
 add column purpose text not null default 'initial' check(purpose in ('initial','recording')),
 add column login_config text check(login_config ~ '^[0-9]{5,32}$'),
 add column catalog_count integer check(catalog_count between 1 and 2000),
 add column synced_at timestamptz,
 add column guest_hash text unique check(guest_hash ~ '^[a-f0-9]{64}$'),
 add column guest_until timestamptz,
 add constraint review_purpose check ((purpose='recording')=(login_config is not null)),
 add constraint review_guest_window check(
 (guest_hash is null and guest_until is null) or
 (purpose='recording' and guest_hash is not null and guest_until is not null
  and synced_at is not null and guest_until<=created_at+interval '30 days')),
 drop constraint wa_review_tests_organization_id_app_id_key,
 add unique(organization_id,app_id,purpose);
grant update(catalog_count,synced_at,guest_hash,guest_until) on public.wa_review_tests to service_role;

-- No browser role can access this function or its source table.
-- Only a fixed projection can cross the reviewer boundary.
create function public.read_wa_evidence(proof text, app text)
returns table(total int,synced timestamptz,receipt text,changed timestamptz,valid_until timestamptz)
language sql stable security invoker set search_path='' as $$
 select t.catalog_count,t.synced_at,t.state,t.updated_at,t.guest_until
 from public.wa_review_tests t join public.organizations o on o.id=t.organization_id
 join public.organization_members m on m.organization_id=o.id and m.user_id=t.actor_id
 join public.whatsapp_accounts a on a.organization_id=o.id
 where t.guest_hash=proof and t.app_id=app and t.purpose='recording'
 and t.guest_until>now() and t.synced_at is not null and t.catalog_count is not null
 and t.provider_id like 'wamid.%' and t.state in ('accepted','sent','delivered','read')
 and m.is_owner and m.membership_status='active' and o.status='active'
 and a.sandbox and a.enabled and not a.send_enabled
 and a.sender_id<>t.sender_id and a.waba_id<>t.waba_id;
$$;
revoke all on function public.read_wa_evidence(text,text) from public,anon,authenticated;
grant execute on function public.read_wa_evidence(text,text) to service_role;
select pg_notify('pgrst','reload schema');
