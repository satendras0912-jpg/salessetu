-- Single-workspace pilot. No customer connection, consent, schedule or dispatch is created.
insert into public.ai_call_providers(provider_code,provider_name,api_base_url,capabilities)
values ('bolna','Bolna','https://api.bolna.ai','{"outbound_calls":true,"recordings":false}'::jsonb)
on conflict (provider_code) do nothing;

create table public.engagement_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  phone text not null check(phone ~ '^\+91[6-9][0-9]{9}$'),
  channel text not null check(channel in ('whatsapp','bolna')),
  state text not null check(state in ('held','accepted','sent','delivered','read','failed','reply','stop','processing','synced')),
  provider_id text, template text, body text, actor_id uuid,
  created_at timestamptz not null default now(),
  unique(organization_id,channel,provider_id)
);
create index engagement_recent on public.engagement_messages(organization_id,channel,phone,created_at desc);
create index engagement_lead on public.engagement_messages(lead_id,created_at desc);
alter table public.engagement_messages enable row level security;
revoke all on public.engagement_messages from public,anon,authenticated;
grant select,insert,update on public.engagement_messages to service_role;

-- Use the lead's current destination, check exclusions and reserve atomically before any network I/O.
create function public.reserve_india_contact(org uuid, buyer uuid, dest text, medium text,
  request_id uuid, actor uuid, template_name text, evidence text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  l public.leads%rowtype;
  local_time time := (clock_timestamp() at time zone 'Asia/Kolkata')::time;
  latest public.ai_call_consents%rowtype;
begin
  if dest is null or dest !~ '^\+91[6-9][0-9]{9}$' or medium not in ('bolna','whatsapp')
    or local_time < time '09:00' or local_time >= time '19:00' then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(org::text || medium || dest,0));
  select * into l from public.leads where id=buyer and organization_id=org and deleted_at is null for update;
  if not found or l.lead_status in ('archived','invalid','duplicate','lost','booked','unqualified')
    or l.consent_status='withdrawn' or l.duplicate_of_lead_id is not null then return false; end if;
  -- Service workers bypass RLS. Recheck the workspace and the approving owner
  -- at reservation time, including after a job has already been queued.
  if not exists(select from public.organizations o where o.id=org and o.status='active')
    or (select r.decision from public.lead_manual_validation_reviews r
      where r.organization_id=org and r.lead_id=buyer
      order by r.reviewed_at desc,r.id desc limit 1) is distinct from 'approved'
    then return false; end if;
  if medium='whatsapp' then
    if l.do_not_whatsapp is distinct from false or l.consent_status is distinct from 'granted'
      or not exists(select from public.organization_members m where m.organization_id=org
        and m.user_id=actor and m.is_owner and m.membership_status='active')
      or actor is null or length(trim(coalesce(evidence,''))) not between 10 and 300
      or template_name is null or template_name !~ '^[a-z0-9_]{1,128}$'
      or public.normalize_ai_call_phone(l.whatsapp_number,'+91') is distinct from dest
      then return false; end if;
  else
    if l.do_not_call is distinct from false or public.normalize_ai_call_phone(l.phone,'+91') is distinct from dest
      or not exists(select 1 from public.ai_call_attempts a join public.ai_call_jobs j on j.id=a.call_job_id
        where a.id=request_id and a.organization_id=org and j.organization_id=org and j.lead_id=buyer
        and a.status='dispatching' and j.status='dispatching' and j.attempt_count=1
        and j.source_type='manual' and j.dispatch_requires_reconciliation
        and j.phone_number=dest and j.call_context->>'requested_via'='india_pilot_confirmation'
        and exists(select from public.organization_members m where m.organization_id=org
          and m.user_id=j.created_by and m.is_owner and m.membership_status='active'))
      then return false; end if;
    select * into latest from public.ai_call_consents c where c.organization_id=org
      and c.consent_type='outbound_ai_call' and public.normalize_ai_call_phone(c.phone_number,'+91')=dest
      order by c.created_at desc,c.id desc limit 1;
    if not found or latest.lead_id is distinct from buyer or latest.consent_status<>'granted'
      or latest.withdrawn_at is not null or latest.expires_at<=now() then return false; end if;
  end if;
  if exists (select 1 from public.engagement_messages m where m.organization_id=org and m.phone=dest
    and m.channel=medium and (m.state in ('held','processing','stop') or m.created_at>now()-interval '24 hours'))
  or exists (select 1 from public.communication_suppression_list s where (s.organization_id=org or s.scope='global')
    and s.status='active' and s.active_from<=now() and (s.active_until is null or s.active_until>now())
    and (coalesce(s.normalized_value,s.suppression_value)=buyer::text or
      right(regexp_replace(coalesce(s.normalized_value,s.suppression_value),'[^0-9]','','g'),10)=right(dest,10)))
  or exists (select 1 from public.communication_preferences p where p.organization_id=org and p.lead_id=buyer
    and (p.preference_status in ('opted_out','restricted') or p.withdrawn_at is not null or p.expires_at<=now()))
  or exists (select 1 from public.communication_preferences_v2 p where p.organization_id=org and p.contact_id=buyer
    and (p.consent_status in ('withdrawn','denied','expired') or p.withdrawn_at is not null
      or p.quiet_hours_enabled or not p.service_allowed or not p.marketing_allowed))
  or exists (select 1 from public.privacy_subjects s where s.organization_id=org and s.lead_id=buyer
    and (s.status<>'active' or exists(select 1 from public.privacy_preferences p where p.subject_id=s.id
      and (p.preference_status<>'opted_in' or p.quiet_hours_start is not null))
    or exists(select 1 from public.privacy_consents c where c.subject_id=s.id
      and (c.status in ('withdrawn','denied','expired') or c.expires_at<=now()))))
  or exists(select 1 from public.privacy_suppressions p left join public.privacy_subjects s on p.subject_id=s.id
    where p.organization_id=org and p.status='active' and p.starts_at<=now() and (p.expires_at is null or p.expires_at>now())
      and (s.lead_id=buyer or right(regexp_replace(p.normalized_value,'[^0-9]','','g'),10)=right(dest,10)))
    then return false; end if;
  insert into public.engagement_messages(id,organization_id,lead_id,phone,channel,state,actor_id,template,body)
    values(request_id,org,buyer,dest,medium,'held',actor,template_name,evidence)
    on conflict do nothing;
  return found;
end $$;
revoke execute on function public.reserve_india_contact(uuid,uuid,text,text,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.reserve_india_contact(uuid,uuid,text,text,uuid,uuid,text,text) to service_role;

-- A signed status may beat the synchronous API response. Match the reservation before accepting its ID.
create function public.record_india_whatsapp_event(org uuid,dest text,message_id text,new_state text,content text,correlation text)
returns void language plpgsql security invoker set search_path = '' as $$
declare buyer uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(org::text || 'whatsapp' || dest,0));
  if new_state in ('reply','stop') then
    select m.lead_id into buyer from public.engagement_messages m where m.organization_id=org
      and m.phone=dest and m.channel='whatsapp' and m.actor_id is not null order by m.created_at desc limit 1;
    -- Do not attach an inbound message to a reassigned or ambiguous number.
    if (select count(*) from public.leads where organization_id=org and deleted_at is null
      and public.normalize_ai_call_phone(whatsapp_number,'+91')=dest)<>1 or not exists
      (select 1 from public.leads where organization_id=org and id=buyer and deleted_at is null
      and public.normalize_ai_call_phone(whatsapp_number,'+91')=dest) then buyer:=null; end if;
    if new_state='stop' or buyer is not null then
      insert into public.engagement_messages(organization_id,lead_id,phone,channel,state,provider_id,body)
        values(org,buyer,dest,'whatsapp',new_state,message_id,case when new_state='reply' then left(content,1000) end)
        on conflict do nothing;
      if new_state='stop' then
        update public.leads set do_not_whatsapp=true where organization_id=org and deleted_at is null
          and public.normalize_ai_call_phone(whatsapp_number,'+91')=dest and do_not_whatsapp is not true;
      end if;
    end if;
  elsif new_state in ('accepted','sent','delivered','read','failed') then
    update public.engagement_messages m set state=new_state,provider_id=message_id
      where m.organization_id=org and m.channel='whatsapp' and m.phone=dest and m.actor_id is not null
        and (m.provider_id=message_id or (m.provider_id is null and m.id::text=correlation))
        and (m.state='held' or (m.state='accepted' and new_state<>'accepted')
          or (m.state='sent' and new_state in ('delivered','read','failed'))
          or (m.state='delivered' and new_state='read'));
    if not found and not exists(select 1 from public.engagement_messages m where m.organization_id=org
      and m.channel='whatsapp' and m.phone=dest and m.provider_id=message_id) and correlation is not null
      and exists(select 1 from public.engagement_messages m where m.organization_id=org and m.id::text=correlation)
      then raise exception 'Conflicting message receipt'; end if;
  end if;
end $$;
revoke execute on function public.record_india_whatsapp_event(uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.record_india_whatsapp_event(uuid,text,text,text,text,text) to service_role;

-- Never claim older work or jobs belonging to another connection during the controlled test.
create function public.claim_india_pilot(org uuid, connection_id uuid, test_phone text, worker text)
returns public.ai_call_jobs language plpgsql security invoker set search_path='' as $$
declare target public.ai_call_jobs%rowtype;
begin
  if (clock_timestamp() at time zone 'Asia/Kolkata')::time not between time '09:00' and time '18:59:59.999999'
    then return null; end if;
  select * into target from public.ai_call_jobs j
    where j.organization_id=org and j.provider_connection_id=connection_id and j.phone_number=test_phone
      and j.status='queued' and j.source_type='manual' and j.attempt_count=0 and j.maximum_attempts>0
      and j.call_context->>'requested_via'='india_pilot_confirmation'
      and exists(select from public.organizations o join public.organization_members m on m.organization_id=o.id
        where o.id=org and o.status='active' and m.user_id=j.created_by and m.is_owner and m.membership_status='active')
      and not j.dispatch_requires_reconciliation and j.created_at>now()-interval '15 minutes'
      and coalesce(j.scheduled_at,now())<=now() and (j.expires_at is null or j.expires_at>now())
    order by j.created_at asc for update skip locked limit 1;
  if not found then return null; end if;
  update public.ai_call_jobs set status='dispatching',started_at=now(),updated_at=now(),
    metadata=metadata || jsonb_build_object('claimed_by',worker,'claimed_at',now())
    where id=target.id returning * into target;
  return target;
end $$;
revoke execute on function public.claim_india_pilot(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.claim_india_pilot(uuid,uuid,text,text) to service_role;
