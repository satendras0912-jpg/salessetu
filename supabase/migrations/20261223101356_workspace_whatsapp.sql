-- Every channel is explicitly provisioned. Credentials stay on the server.
create table public.whatsapp_accounts (
 organization_id uuid primary key references public.organizations(id) on delete restrict,
 waba_id text not null unique check(waba_id ~ '^[0-9]{4,32}$'),
 sender_id text not null unique check(sender_id ~ '^[0-9]{4,32}$'),
 display_number text not null unique check(display_number ~ '^\+[1-9][0-9]{7,14}$'),
 sandbox boolean not null default true,
 enabled boolean not null default true,
 send_enabled boolean not null default false,
 synced_at timestamptz,
 check(not send_enabled or (enabled and synced_at is not null))
);
-- Pending numbers do not reserve, authorize or reassign a channel.
create table public.whatsapp_requests (
 organization_id uuid primary key references public.organizations(id) on delete cascade,
 requested_number text not null check(requested_number ~ '^\+[1-9][0-9]{7,14}$'),
 requested_by uuid not null references auth.users(id),
 requested_at timestamptz not null default now()
);
create table public.whatsapp_templates (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 name text not null check(name ~ '^[a-z0-9_]{1,128}$'),
 language text not null check(language ~ '^[a-z]{2,3}(_[A-Z]{2})?$'),
 body text not null check(length(trim(body)) between 1 and 4096),
 source text not null default 'draft' check(source in ('draft','meta','sample')),
 state text not null default 'draft' check(state in ('draft','approved','pending','rejected','unsupported','unavailable','test')),
 updated_at timestamptz not null default now(),
 unique(organization_id,source,name,language),
 check((source='draft' and state='draft') or (source='sample' and state='test') or
       (source='meta' and state not in ('draft','test')))
);
alter table public.whatsapp_accounts enable row level security;
alter table public.whatsapp_requests enable row level security;
alter table public.whatsapp_templates enable row level security;
revoke all on public.whatsapp_accounts,public.whatsapp_requests,public.whatsapp_templates from public,anon,authenticated,service_role;
grant select,insert,update on public.whatsapp_accounts,public.whatsapp_requests,public.whatsapp_templates to service_role;
grant delete on public.whatsapp_templates to service_role;
alter table public.engagement_messages add column wa_reviewed_at timestamptz, add column wa_language text;
create index engagement_wa_threads on public.engagement_messages(organization_id,phone,created_at desc,id desc) where channel='whatsapp';

-- Resolve signed Meta events to a single active workspace. No organization from a payload is trusted.
create function public.receive_workspace_whatsapp(org uuid, account text, sender text, dest text, event_id text, event_state text, content text, correlation text)
returns void language plpgsql security invoker set search_path='' as $$
declare buyer uuid;
begin
 if not exists(select 1 from public.whatsapp_accounts a join public.organizations o on o.id=a.organization_id
 where a.organization_id=org and a.waba_id=account and a.sender_id=sender and a.enabled and o.status='active') then return; end if;
 if dest is null or dest !~ '^\+91[6-9][0-9]{9}$' or coalesce(length(event_id),0) not between 1 and 512 then return; end if;
 if event_state in ('sent','delivered','read','failed','stop') then
   perform public.record_india_whatsapp_event(org,dest,event_id,event_state,null,correlation);
 elsif event_state='reply' then
   perform pg_advisory_xact_lock(hashtextextended(org::text || 'whatsapp' || dest,0));
   -- Never guess on duplicate or reassigned numbers. New inbound contacts stay in the owner inbox.
   select case when count(*)=1 then (array_agg(l.id))[1] end into buyer
   from public.leads l where l.organization_id=org and l.deleted_at is null and
     public.normalize_ai_call_phone(l.whatsapp_number,'+91')=dest;
   if buyer is distinct from coalesce((select m.lead_id from public.engagement_messages m
    where m.organization_id=org and m.channel='whatsapp' and m.phone=dest and m.actor_id is not null
    order by m.created_at desc,m.id desc limit 1),buyer) then buyer:=null; end if;
   insert into public.engagement_messages(organization_id,lead_id,phone,channel,state,provider_id,body)
   values(org,buyer,dest,'whatsapp','reply',event_id,left(content,1000)) on conflict do nothing;
 end if;
end $$;

-- Template approval, sender, organization and existing lead consent are checked in one transaction.
create function public.reserve_workspace_whatsapp(org uuid,account text,sender text,template_id uuid,
 buyer uuid,dest text,request_id uuid,actor uuid,evidence text,expected_body text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare item public.whatsapp_templates;
begin
 perform 1 from public.whatsapp_accounts a join public.organizations o on o.id=a.organization_id
 where a.organization_id=org and a.waba_id=account and a.sender_id=sender and a.enabled and a.send_enabled
 and o.status='active' and a.display_number<>dest for share of a;
 if not found then return false; end if;
 select * into item from public.whatsapp_templates t where t.organization_id=org and t.id=template_id
 and t.source='meta' and t.state='approved' and t.body=expected_body for share;
 if not found then return false; end if;
 if public.reserve_india_contact(org,buyer,dest,'whatsapp',request_id,actor,item.name,evidence) is not true then return false; end if;
 update public.engagement_messages set wa_language=item.language where id=request_id and organization_id=org;
 return true;
end $$;

-- Complete snapshots only. Never retain previously approved status after a template disappears.
create function public.sync_workspace_whatsapp(org uuid, account text,sender text,items jsonb)
returns void language plpgsql security invoker set search_path='' as $$
begin
 update public.whatsapp_accounts a set synced_at=now() where a.organization_id=org and a.waba_id=account and a.sender_id=sender and a.enabled;
 if not found or jsonb_typeof(items) is distinct from 'array' then raise exception 'Channel unavailable';end if;
 update public.whatsapp_templates set state='unavailable',updated_at=now() where organization_id=org and source='meta';
 insert into public.whatsapp_templates(organization_id,source,name,language,body,state)
 select org,'meta',t.name,t.language,t.body,t.state from jsonb_to_recordset(items) as t(name text,language text,body text,state text)
 on conflict(organization_id,source,name,language) do update set state=excluded.state,body=excluded.body,updated_at=now();
end $$;

create function public.workspace_whatsapp_inbox(org uuid, actor uuid, bucket text, digits text, page_no integer)
returns table(thread_id uuid,phone text,latest_state text,preview text,last_at timestamptz,unread bigint,stopped boolean,total bigint)
language sql stable security invoker set search_path='' as $$
 with ranked as (
 select m.id,m.phone,m.state,m.created_at,
 case when m.state='reply' then m.body when m.state='stop' then 'Opted out' else m.template end as preview,
 row_number() over w as place,
 count(*) filter(where m.state in ('reply','stop') and m.wa_reviewed_at is null) over (partition by m.phone) as unread,
 bool_or(m.state='stop') over (partition by m.phone) as stopped
 from public.engagement_messages m where m.organization_id=org and m.channel='whatsapp'
 and m.phone like '%'||digits||'%' and digits ~ '^[0-9]{0,15}$'
 and exists(select 1 from public.organizations o join public.organization_members om on om.organization_id=o.id
 where o.id=org and o.status='active' and om.user_id=actor and om.membership_status='active' and om.is_owner)
 window w as (partition by m.phone order by m.created_at desc,m.id desc)
 )
 select r.id,r.phone,r.state,r.preview,r.created_at,r.unread,r.stopped,count(*) over()
 from ranked r where r.place=1 and (bucket='all' or (bucket='unread' and r.unread>0) or (bucket='stop' and r.stopped))
 order by r.created_at desc,r.id desc limit 20 offset (greatest(0,least(page_no,100000))*20);
$$;
revoke execute on function public.receive_workspace_whatsapp(uuid,text,text,text,text,text,text,text),
 public.reserve_workspace_whatsapp(uuid,text,text,uuid,uuid,text,uuid,uuid,text,text),
 public.sync_workspace_whatsapp(uuid,text,text,jsonb),public.workspace_whatsapp_inbox(uuid,uuid,text,text,integer)
 from public,anon,authenticated;
grant execute on function public.receive_workspace_whatsapp(uuid,text,text,text,text,text,text,text),
 public.reserve_workspace_whatsapp(uuid,text,text,uuid,uuid,text,uuid,uuid,text,text),
 public.sync_workspace_whatsapp(uuid,text,text,jsonb),public.workspace_whatsapp_inbox(uuid,uuid,text,text,integer) to service_role;
select pg_notify('pgrst','reload schema');
