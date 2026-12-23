-- Additive, dormant by default. Only the backend can change a pilot.
alter table public.tenant_voice_setup
 add column owner_enabled boolean not null default false,
 add column monthly_call_limit integer not null default 0 check(monthly_call_limit between 0 and 1000),
 add column script_style text not null default 'hindi' check(script_style in ('hindi','hinglish')),
 add column controls_updated_at timestamptz,
 add column controls_updated_by uuid references auth.users(id),
 add constraint voice_owner_needs_authorization check(not owner_enabled or (pilot_authorized and monthly_call_limit > 0));

-- Keep a non-identifying debit even if a lead is deleted. A failed/unknown send
-- consumes one slot until month end. No automatic refunds on timeouts.
create table public.voice_pilot_debits(
 attempt_id uuid primary key,
 organization_id uuid not null references public.organizations(id) on delete cascade,
 reserved_at timestamptz not null default clock_timestamp()
);
create index voice_debit_month on public.voice_pilot_debits(organization_id,reserved_at);
alter table public.voice_pilot_debits enable row level security;
revoke all on public.voice_pilot_debits from public,anon,authenticated,service_role;
grant insert,select on public.voice_pilot_debits to service_role;

create function public.voice_controls(org uuid,actor uuid,operation text,cap integer,style text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare s public.tenant_voice_setup;
begin
 select * into s from public.tenant_voice_setup where organization_id=org and enabled for update;
 if not found or not exists(select from public.organization_members m join public.organizations o on o.id=m.organization_id
    where m.organization_id=org and m.user_id=actor and m.is_owner and m.membership_status='active' and o.status='active')
 then return false; end if;
 if operation='settings' then
   if cap is null or cap not between 0 and 1000 or style is null or style not in ('hindi','hinglish') then return false; end if;
   update public.tenant_voice_setup set monthly_call_limit=cap,script_style=style,
     owner_enabled=owner_enabled and cap>0 and script_style=style,
     pilot_authorized=pilot_authorized and script_style=style,
     controls_updated_at=now(),controls_updated_by=actor where organization_id=org;
 elsif operation='pause' then
   update public.tenant_voice_setup set owner_enabled=false,controls_updated_at=now(),controls_updated_by=actor where organization_id=org;
 elsif operation='resume' and s.pilot_authorized and not s.calls_blocked and s.monthly_call_limit>0
    and s.checked_at>now()-interval '2 minutes' and s.script_style=style and s.monthly_call_limit=cap then
   update public.tenant_voice_setup set owner_enabled=true,controls_updated_at=now(),controls_updated_by=actor where organization_id=org;
 else return false;
 end if;
 return true;
end $$;

-- Serialized across destinations, even if two workers are ready together.
-- The existing reservation checks manual validation, owner, consent, cooldown,
-- privacy preferences and IST contact hours within this same transaction.
create function public.reserve_voice_pilot(org uuid,attempt uuid,dest text,conn uuid,sub_id text,agent text,sender text,style text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare s public.tenant_voice_setup; buyer uuid; month_start timestamptz;
begin
 select * into s from public.tenant_voice_setup where organization_id=org and enabled and owner_enabled
  and pilot_authorized and not calls_blocked and kyc_state='verified' and checked_at>now()-interval '2 minutes'
  and connection_id=conn and sub_auth_id=sub_id and agent_ref=agent and caller_id=sender and script_style=style for update;
 if not found then return false; end if;
 month_start:=date_trunc('month',clock_timestamp() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
 if (select count(*) from public.voice_pilot_debits where organization_id=org and reserved_at>=month_start)>=s.monthly_call_limit
   or exists(select from public.voice_pilot_debits where attempt_id=attempt) then return false; end if;
 select j.lead_id into buyer from public.ai_call_attempts a
 join public.ai_call_jobs j on j.id=a.call_job_id and j.organization_id=org and j.provider_connection_id=conn
 join public.ai_call_provider_connections c on c.id=conn and c.organization_id=org and c.status='active' and c.outbound_phone_number=sender
 join public.ai_call_providers p on p.id=c.provider_id and p.provider_code='bolna' and p.status='active'
 join public.ai_call_script_templates t on t.id=j.script_template_id and t.organization_id=org and t.status='active' and not t.allow_recording and t.script_type='qualification'
 join public.ai_call_qualification_schemas q on q.id=j.qualification_schema_id and q.organization_id=org and q.status='active'
 where a.organization_id=org and a.id=attempt and a.provider_connection_id=conn and a.to_phone_number=dest and a.from_phone_number=sender
   and j.created_at>now()-interval '15 minutes' and j.created_at>=s.controls_updated_at and j.attempt_count=1;
 if buyer is null or exists(select from public.ai_call_suppression_list x where x.organization_id=org and x.is_active
    and x.active_from<=now() and (x.active_until is null or x.active_until>now())
    and (x.lead_id=buyer or public.normalize_ai_call_phone(x.phone_number,'+91')=dest)) then return false; end if;
 if public.reserve_india_contact(org,buyer,dest,'bolna',attempt,null,null,null) is not true then return false; end if;
 update public.ai_call_jobs set maximum_attempts=1 where organization_id=org and id=(select call_job_id from public.ai_call_attempts where id=attempt and organization_id=org);
 insert into public.voice_pilot_debits(organization_id,attempt_id) values(org,attempt);
 return true;
end $$;

create function public.voice_month(org uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
   'reserved',count(*),'pending',count(*) filter(where a.completed_at is null),
   'seconds',coalesce(sum(a.call_duration_seconds),0),
   'usd',coalesce(sum(a.provider_cost) filter(where a.provider_currency='USD'),0),
   'missing',count(*) filter(where a.provider_cost is null or a.provider_currency is distinct from 'USD' or a.call_duration_seconds is null),
   'stops',count(*) filter(where a.call_metrics->>'contact_stopped'='true'),
   'scored',count(r.id),'average',round(avg(r.normalized_score),1)
 ) from public.voice_pilot_debits d
 left join public.ai_call_attempts a on a.id=d.attempt_id and a.organization_id=d.organization_id
 left join public.ai_call_qualification_results r on r.call_attempt_id=d.attempt_id and r.organization_id=d.organization_id
   and r.status in ('qualified_hot','qualified_warm','qualified_cold','unqualified')
 where d.organization_id=org and d.reserved_at>=date_trunc('month',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'
$$;

revoke execute on function public.voice_controls(uuid,uuid,text,integer,text), public.reserve_voice_pilot(uuid,uuid,text,uuid,text,text,text,text), public.voice_month(uuid) from public,anon,authenticated;
grant execute on function public.voice_controls(uuid,uuid,text,integer,text), public.reserve_voice_pilot(uuid,uuid,text,uuid,text,text,text,text), public.voice_month(uuid) to service_role;


-- A manual stop remains available while the pilot is paused.
create function public.stop_voice_contact(org uuid,actor uuid,buyer uuid,dest text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if dest is null or dest !~ '^\+91[6-9][0-9]{9}$' or not exists(
  select from public.organization_members m join public.organizations o on o.id=m.organization_id
  where m.organization_id=org and m.user_id=actor and m.is_owner and m.membership_status='active' and o.status='active'
 ) then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended(org::text || 'bolna' || dest,0));
 update public.leads set do_not_call=true where organization_id=org and id=buyer and deleted_at is null
  and public.normalize_ai_call_phone(phone,'+91')=dest;
 if not found then return false; end if;
 insert into public.ai_call_suppression_list(organization_id,lead_id,phone_number,suppression_type,source,created_by)
 values(org,buyer,dest,'do_not_call','owner',actor)
 on conflict(organization_id,phone_number,suppression_type) do update set is_active=true,active_from=now(),active_until=null,
    lead_id=excluded.lead_id,source=excluded.source,created_by=excluded.created_by;
 insert into public.ai_call_consents(organization_id,lead_id,phone_number,consent_type,consent_status,withdrawn_at,captured_by,consent_source)
 values(org,buyer,dest,'outbound_ai_call','withdrawn',now(),actor,'agent');
 return true;
end $$;
revoke execute on function public.stop_voice_contact(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.stop_voice_contact(uuid,uuid,uuid,text) to service_role;

-- Ensure a revocation succeeds even when the owner switch was previously on.
create function public.reset_voice_approval() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if not new.enabled or new.calls_blocked or
    row(new.parent_auth_id,new.sub_auth_id,new.agent_ref,new.caller_id,new.connection_id,new.legal_name,new.entity_type,new.script_style)
    is distinct from
    row(old.parent_auth_id,old.sub_auth_id,old.agent_ref,old.caller_id,old.connection_id,old.legal_name,old.entity_type,old.script_style)
 then new.pilot_authorized:=false; end if;
 if not new.pilot_authorized or new.monthly_call_limit=0 then new.owner_enabled:=false; end if;
 if row(new.legal_name,new.entity_type) is distinct from row(old.legal_name,old.entity_type) then
   new.prepared_at:=null;
   new.prepared_by:=null;
   new.kyc_state:='review';
   new.calls_blocked:=true;
 end if;
 return new;
end $$;
revoke execute on function public.reset_voice_approval() from public,anon,authenticated;
grant execute on function public.reset_voice_approval() to service_role;
create trigger reset_voice_approval before update on public.tenant_voice_setup
 for each row execute function public.reset_voice_approval();
select pg_notify('pgrst','reload schema');
