-- Operator-provisioned test only. No browser may add or choose a recipient.
create table public.wa_review_tests (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.whatsapp_accounts(organization_id) on delete cascade,
 actor_id uuid not null references auth.users(id) on delete cascade,
 app_id text not null check(app_id ~ '^[0-9]{5,32}$'),
 waba_id text not null check(waba_id ~ '^[0-9]{5,32}$'),
 sender_id text not null check(sender_id ~ '^[0-9]{5,32}$'),
 display_number text not null check(display_number ~ '^\+1555[0-9]{7}$'),
 recipient text not null check(recipient ~ '^\+91[6-9][0-9]{9}$'),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 claimed_at timestamptz,
 provider_id text unique,
 state text not null default 'ready' check(state in ('ready','held','accepted','sent','delivered','read','failed')),
 updated_at timestamptz not null default now(),
 check(expires_at>created_at and expires_at<=created_at+interval '3 hours'),
 unique(organization_id,app_id)
);
alter table public.wa_review_tests enable row level security;
revoke all on public.wa_review_tests from public,anon,authenticated,service_role;
grant select on public.wa_review_tests to service_role;
grant update(claimed_at,provider_id,state,updated_at) on public.wa_review_tests to service_role;

create function public.claim_wa_review(tid uuid,org uuid,actor uuid,app text,account text,sender text)
returns text language plpgsql security invoker set search_path='' as $$
declare dest text;
begin
 update public.wa_review_tests t set state='held',claimed_at=now(),updated_at=now()
 where t.id=tid and t.organization_id=org and t.actor_id=actor and t.app_id=app and t.waba_id=account and t.sender_id=sender
 and t.expires_at>clock_timestamp() and t.state='ready' and t.claimed_at is null
 and exists(select 1 from public.whatsapp_accounts a join public.organizations o on o.id=a.organization_id
   join public.organization_members om on om.organization_id=o.id and om.user_id=actor
   where o.id=org and o.status='active' and om.membership_status='active' and om.is_owner
     and a.enabled and not a.send_enabled and a.sandbox)
 and not exists(select 1 from public.whatsapp_accounts a where a.waba_id=account or a.sender_id=sender or a.display_number=t.display_number)
 and not exists(select 1 from public.leads l where l.organization_id=org and
 (public.normalize_ai_call_phone(l.whatsapp_number,'+91')=t.recipient or public.normalize_ai_call_phone(l.phone,'+91')=t.recipient))
 and not exists(select 1 from public.engagement_messages m where m.organization_id=org and m.channel='whatsapp' and m.phone=t.recipient and m.state in ('stop','held','processing'))
 and not exists(select 1 from public.communication_suppression_list s where (s.organization_id=org or s.scope='global')
 and s.status='active' and s.active_from<=now() and (s.active_until is null or s.active_until>now())
 and right(regexp_replace(coalesce(s.normalized_value,s.suppression_value),'[^0-9]','','g'),10)=right(t.recipient,10))
 returning t.recipient into dest;
 return dest;
end $$;

create function public.wa_review_receipt(app text,account text,sender text,dest text,mid text,receipt text,request_ref text)
returns void language sql security invoker set search_path='' as $$
 update public.wa_review_tests t set state=receipt,provider_id=mid,updated_at=now()
 where t.app_id=app and t.waba_id=account and t.sender_id=sender and t.recipient=dest
 and t.claimed_at is not null and t.claimed_at>now()-interval '48 hours'
 and mid like 'wamid.%' and receipt in ('accepted','sent','delivered','read','failed')
 and (t.provider_id=mid or (t.provider_id is null and t.id::text=request_ref))
 and (t.state='held' or (t.state='accepted' and receipt<>'accepted') or
    (t.state='sent' and receipt in ('delivered','read','failed')) or (t.state='delivered' and receipt='read'));
$$;
revoke execute on function public.claim_wa_review(uuid,uuid,uuid,text,text,text),public.wa_review_receipt(text,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.claim_wa_review(uuid,uuid,uuid,text,text,text),public.wa_review_receipt(text,text,text,text,text,text,text) to service_role;
select pg_notify('pgrst','reload schema');
