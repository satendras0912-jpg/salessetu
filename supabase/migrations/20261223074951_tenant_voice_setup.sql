-- Enrolment is explicit. Never provision a workspace from a global API key.
create table public.tenant_voice_setup (
 organization_id uuid primary key references public.organizations(id) on delete restrict,
 legal_name text not null check(length(trim(legal_name)) between 2 and 160),
 entity_type text not null check(entity_type in ('private_limited','llp','partnership','public_limited','proprietorship','individual')),
 enabled boolean not null default false,
 phase text not null default 'invited' check(phase in ('invited','creating','review','linked')),
 prepared_at timestamptz, prepared_by uuid references auth.users(id),
 initiated_by uuid references auth.users(id), initiated_at timestamptz,
 parent_auth_id text, sub_auth_id text unique, sealed_token text,
 kyc_state text not null default 'pending' check(kyc_state in ('pending','partial','failed','verified','review')),
 calls_blocked boolean not null default true,
 checked_at timestamptz, session_requested_at timestamptz,
 agent_ref text unique, caller_id text unique, connection_id uuid unique references public.ai_call_provider_connections(id),
 pilot_authorized boolean not null default false,
 check ((phase='linked') = (sub_auth_id is not null)),
 check (phase<>'linked' or (parent_auth_id is not null and sealed_token is not null and sub_auth_id ~ '^SA_[A-Za-z0-9_-]+$')),
 check (calls_blocked or (phase='linked' and kyc_state='verified' and checked_at is not null)),
 check (caller_id is null or caller_id ~ '^\+91[1-9][0-9]{9}$'),
 check (not pilot_authorized or (enabled and not calls_blocked and agent_ref is not null and caller_id is not null and connection_id is not null))
);
alter table public.tenant_voice_setup enable row level security;
revoke all on public.tenant_voice_setup from public,anon,authenticated,service_role;
grant select,insert,update on public.tenant_voice_setup to service_role;

-- One irreversible remote create at a time. Unknown results require reconciliation.
create function public.begin_voice_setup(org uuid,actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.tenant_voice_setup s set phase='creating',initiated_by=actor,initiated_at=now()
 where s.organization_id=org and s.enabled and s.phase='invited' and s.prepared_by=actor and s.prepared_at is not null
 and exists(select from public.organizations o join public.organization_members m on m.organization_id=o.id
   where o.id=org and o.status='active' and m.user_id=actor and m.is_owner and m.membership_status='active');
 return found;
end $$;
revoke execute on function public.begin_voice_setup(uuid,uuid) from public,anon,authenticated;
grant execute on function public.begin_voice_setup(uuid,uuid) to service_role;

-- A verified provider pairing does not authorize a test or activate a script.
create function public.bind_voice_line(org uuid,actor uuid,sub_id text,agent text,sender text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare profile public.tenant_voice_setup; conn uuid;
begin
 select * into profile from public.tenant_voice_setup s
 where s.organization_id=org and s.sub_auth_id=sub_id and s.enabled and s.phase='linked'
   and s.kyc_state='verified' and not s.calls_blocked and s.checked_at>now()-interval '2 minutes'
   and exists(select from public.organizations o join public.organization_members m on m.organization_id=o.id
     where o.id=org and o.status='active' and m.user_id=actor and m.is_owner and m.membership_status='active')
 for update;
 if not found or sender is null or sender !~ '^\+91[1-9][0-9]{9}$' or agent is null or agent !~ '^[A-Za-z0-9_-]{6,128}$' then raise exception 'Voice binding unavailable'; end if;
 if profile.connection_id is not null then
   if profile.agent_ref=agent and profile.caller_id=sender then return profile.connection_id; end if;
   raise exception 'Existing line requires operator review';
 end if;
 insert into public.ai_call_provider_connections(organization_id,provider_id,connection_name,status,outbound_phone_number)
 select org,p.id,'Vobiz / Bolna pilot','inactive',sender from public.ai_call_providers p where p.provider_code='bolna' and p.status='active'
 returning id into strict conn;
 update public.tenant_voice_setup set connection_id=conn,caller_id=sender,agent_ref=agent,pilot_authorized=false where organization_id=org;
 return conn;
end $$;
revoke execute on function public.bind_voice_line(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.bind_voice_line(uuid,uuid,text,text,text) to service_role;
select pg_notify('pgrst','reload schema');
