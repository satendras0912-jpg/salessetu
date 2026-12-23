-- Keep existing grants at their original expiry. No automatic issuance or renewal.
alter table public.wa_review_tests
  add column guest_issued_at timestamptz,
  drop constraint review_guest_window,
  add constraint review_guest_window check (
    (guest_hash is null and guest_until is null and guest_issued_at is null)
    or (purpose='recording' and guest_hash is not null and guest_until is not null
        and synced_at is not null and (
          (guest_issued_at is null and guest_until<=created_at+interval '30 days')
          or (guest_issued_at is not null and isfinite(guest_issued_at)
              and guest_issued_at>=created_at and guest_until>guest_issued_at
              and guest_until <= ((guest_issued_at at time zone 'UTC') + interval '1 year') at time zone 'UTC')
        ))
  );
grant update(guest_issued_at) on public.wa_review_tests to service_role;

-- Service only. A single row and compare-and-set prevent concurrent grants.
-- An expired recording permit may be reviewed but can never be re-opened here.
create function public.manage_wa_review_key(
  test_id uuid, tenant_id uuid, owner_id uuid, platform_app text,
  prior_end timestamptz, operation text, key_digest text
) returns table(expires timestamptz)
language sql security invoker set search_path='' set timezone='UTC' as $$
  update public.wa_review_tests t
  set guest_hash=key_digest,
      guest_issued_at=case when operation<>'revoke' then statement_timestamp() end,
      guest_until=case operation
        when 'annual' then statement_timestamp()+interval '1 year'
        when 'issue' then statement_timestamp()+interval '7 days'
        end
  where t.id=test_id and t.organization_id=tenant_id and t.actor_id=owner_id
    and t.app_id=platform_app and t.purpose='recording'
    and t.guest_until is not distinct from prior_end
    and exists (
      select 1 from public.organization_members m
      join public.organizations o on o.id=m.organization_id
      where m.organization_id=tenant_id and m.user_id=owner_id
        and m.is_owner and m.membership_status='active' and o.status='active'
    )
    and (
      (operation='revoke' and key_digest is null)
      or (operation in ('issue','annual') and key_digest ~ '^[a-f0-9]{64}$'
        and key_digest is distinct from t.guest_hash
        and t.synced_at is not null and t.catalog_count is not null
        and t.claimed_at is not null and t.provider_id like 'wamid.%'
        and t.state in ('accepted','sent','delivered','read')
        and exists (
          select 1 from public.whatsapp_accounts a
          where a.organization_id=t.organization_id and a.sandbox and a.enabled
            and not a.send_enabled and a.sender_id<>t.sender_id and a.waba_id<>t.waba_id
        ))
    )
  returning t.guest_until;
$$;
revoke all on function public.manage_wa_review_key(uuid,uuid,uuid,text,timestamptz,text,text)
  from public,anon,authenticated;
grant execute on function public.manage_wa_review_key(uuid,uuid,uuid,text,timestamptz,text,text)
  to service_role;
select pg_notify('pgrst','reload schema');
