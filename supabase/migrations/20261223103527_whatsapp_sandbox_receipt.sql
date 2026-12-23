-- An operator can authorize one reply to a recent test phone. No client or API
-- role can create a permit. Neither credentials nor extra copies of phones are stored.
create table public.whatsapp_test_permits (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.whatsapp_accounts(organization_id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  inbound_id uuid not null unique references public.engagement_messages(id) on delete cascade,
  waba_id text not null,
  sender_id text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (expires_at>created_at and expires_at<=created_at+interval '1 hour')
);
alter table public.whatsapp_test_permits enable row level security;
revoke all on public.whatsapp_test_permits from public,anon,authenticated,service_role;
grant select on public.whatsapp_test_permits to service_role;
create index whatsapp_permit_scope on public.whatsapp_test_permits(organization_id,actor_id,expires_at);

-- Reserve the same id used in the outbound ledger before any POST. Never retry an
-- ambiguous delivery. The destination comes from a signed webhook, never the form.
create function public.reserve_whatsapp_test(org uuid, actor uuid, account text, sender text, permit uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare dest text;
begin
 select m.phone into dest
 from public.whatsapp_test_permits p
 join public.engagement_messages m on m.id=p.inbound_id and m.organization_id=p.organization_id
 join public.whatsapp_accounts a on a.organization_id=p.organization_id and a.waba_id=p.waba_id and a.sender_id=p.sender_id
 join public.organization_members om on om.organization_id=p.organization_id and om.user_id=p.actor_id
 join public.organizations o on o.id=p.organization_id
 where p.id=permit and p.organization_id=org and p.actor_id=actor and p.waba_id=account and p.sender_id=sender
   and a.sandbox and a.enabled and not a.send_enabled and a.display_number<>m.phone
   and om.is_owner and om.membership_status='active' and o.status='active'
   and m.channel='whatsapp' and m.state='reply' and m.provider_id like 'wamid.%'
   and m.actor_id is null and m.lead_id is null and m.created_at>now()-interval '2 hours'
   and p.created_at>=m.created_at and p.created_at<=now() and p.expires_at>clock_timestamp()
 for share of a;
 if dest is null then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended(org::text || 'whatsapp' || dest,0));
 if (clock_timestamp() at time zone 'Asia/Kolkata')::time not between time '09:00' and time '18:59:59.999999'
 or not exists(select 1 from public.whatsapp_test_permits where id=permit and expires_at>clock_timestamp())
 or exists(select 1 from public.engagement_messages m where m.organization_id=org and m.phone=dest
    and m.channel='whatsapp' and (m.state in ('stop','held','processing') or (m.actor_id is not null and m.created_at>now()-interval '24 hours')))
 or exists(select 1 from public.leads l where l.organization_id=org and
   (public.normalize_ai_call_phone(l.whatsapp_number,'+91')=dest or public.normalize_ai_call_phone(l.phone,'+91')=dest))
 or exists(select 1 from public.communication_suppression_list s where (s.organization_id=org or s.scope='global')
    and s.status='active' and s.active_from<=now() and (s.active_until is null or s.active_until>now())
    and right(regexp_replace(coalesce(s.normalized_value,s.suppression_value),'[^0-9]','','g'),10)=right(dest,10))
 then return null; end if;
 insert into public.engagement_messages(id,organization_id,phone,channel,state,actor_id,template,wa_language)
 values(permit,org,dest,'whatsapp','held',actor,'hello_world','en_US') on conflict do nothing;
 if not found then return null; end if;
 return dest;
end $$;
revoke execute on function public.reserve_whatsapp_test(uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.reserve_whatsapp_test(uuid,uuid,text,text,uuid) to service_role;
select pg_notify('pgrst','reload schema');
