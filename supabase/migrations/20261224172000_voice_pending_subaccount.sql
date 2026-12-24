-- A create receipt is not a link. Never retry the external POST on an unknown result.
alter table public.tenant_voice_setup
 add column pending_sub_auth_id text,
 add constraint pending_voice_account_is_inert check (
   pending_sub_auth_id is null or (
     phase='review' and sub_auth_id is null and initiated_by is not null
     and pending_sub_auth_id ~ '^SA_[A-Za-z0-9_-]{4,96}$'
     and parent_auth_id is not null and sealed_token is not null
     and calls_blocked and not pilot_authorized and not owner_enabled
     and connection_id is null and caller_id is null and agent_ref is null
   )
 );
-- Reserve the same namespace during recovery as after linking.
create unique index voice_one_account_per_workspace
 on public.tenant_voice_setup ((coalesce(pending_sub_auth_id,sub_auth_id)))
 where pending_sub_auth_id is not null or sub_auth_id is not null;

-- Only trusted server code calls this after both read-only provider checks.
create function public.finish_voice_setup(
 org uuid, actor uuid, expected_parent text, expected_sub text,
 expected_name text, expected_entity text
) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.tenant_voice_setup s
 set phase='linked', sub_auth_id=s.pending_sub_auth_id, pending_sub_auth_id=null,
     kyc_state='pending', checked_at=null, calls_blocked=true,
     pilot_authorized=false, owner_enabled=false
 where s.organization_id=org and s.enabled and s.phase='review'
   and s.pending_sub_auth_id=expected_sub and s.parent_auth_id=expected_parent
   and s.legal_name=expected_name and s.entity_type=expected_entity
   and s.initiated_by=actor and s.prepared_by=actor and s.prepared_at is not null
   and exists (select from public.organizations o
     join public.organization_members m on m.organization_id=o.id
     where o.id=org and o.status='active' and m.user_id=actor
       and m.is_owner and m.membership_status='active');
 return found;
end $$;
revoke execute on function public.finish_voice_setup(uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.finish_voice_setup(uuid,uuid,text,text,text,text) to service_role;
select pg_notify('pgrst','reload schema');
