-- Separate platform onboarding from all existing manually provisioned numbers.
-- Only a verified owner may reserve a fresh number. Nothing is reassigned.
create table public.wa_signup_sessions (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  app_id text not null check(app_id ~ '^[0-9]{4,32}$'),
  nonce uuid not null unique,
  state text not null check(state in ('open','checking','activating','review','connected')),
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);
create table public.wa_platform_connections (
  organization_id uuid primary key references public.whatsapp_accounts(organization_id) on delete restrict,
  app_id text not null,
  waba_id text not null unique,
  sender_id text not null unique,
  display_number text not null unique,
  sealed_token text not null check(length(sealed_token) between 60 and 12000),
  token_expires_at timestamptz,
  connected_at timestamptz,
  revoked_at timestamptz
);
alter table public.wa_signup_sessions enable row level security;
alter table public.wa_platform_connections enable row level security;
revoke all on public.wa_signup_sessions,public.wa_platform_connections from public,anon,authenticated,service_role;
grant select,insert,update on public.wa_signup_sessions,public.wa_platform_connections to service_role;

create function public.wa_signup_step(org uuid,actor uuid,app text,ticket uuid,action_name text,
  account text default null,sender text default null,phone text default null,
  sealed text default null,valid_until timestamptz default null)
returns boolean language plpgsql security invoker set search_path='' as $$
declare s public.wa_signup_sessions;
begin
 if not exists(select 1 from public.organization_members om join public.organizations o on o.id=om.organization_id
    where om.organization_id=org and om.user_id=actor and om.is_owner and om.membership_status='active' and o.status='active')
    or ticket is null or app is null then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended('wa_signup:'||org::text,0));
 select * into s from public.wa_signup_sessions where organization_id=org for update;
 if action_name='begin' then
    if s.state in ('activating','connected','review') or exists(select 1 from public.whatsapp_accounts where organization_id=org)
       or (s.state='checking' and s.expires_at>now()) then return false; end if;
    insert into public.wa_signup_sessions(organization_id,actor_id,app_id,nonce,state,expires_at)
      values(org,actor,app,ticket,'open',now()+interval '15 minutes')
    on conflict(organization_id) do update set actor_id=actor,app_id=app,nonce=ticket,state='open',
      expires_at=now()+interval '15 minutes',updated_at=now();
    return true;
 end if;
 if s.nonce is distinct from ticket or s.actor_id<>actor or s.app_id<>app then return false; end if;
 if action_name='claim' and s.state='open' and s.expires_at>clock_timestamp()
    and not exists(select 1 from public.whatsapp_accounts where organization_id=org) then
    update public.wa_signup_sessions set state='checking',updated_at=now(),expires_at=now()+interval '2 minutes' where organization_id=org;
 elsif action_name='reserve' and s.state='checking' and s.expires_at>clock_timestamp() and sealed is not null
    and (valid_until is null or valid_until>now()+interval '5 minutes') then
    insert into public.whatsapp_accounts(organization_id,waba_id,sender_id,display_number,sandbox,enabled,send_enabled)
      values(org,account,sender,phone,false,false,false) on conflict do nothing;
    if not found then return false; end if;
    insert into public.wa_platform_connections(organization_id,app_id,waba_id,sender_id,display_number,sealed_token,token_expires_at)
      values(org,app,account,sender,phone,sealed,valid_until);
    update public.wa_signup_sessions set state='activating',updated_at=now() where organization_id=org;
 elsif action_name='finish' and s.state='activating' and s.expires_at>clock_timestamp() then
    update public.wa_platform_connections set connected_at=now() where organization_id=org and app_id=app
      and waba_id=account and sender_id=sender and display_number=phone and revoked_at is null and connected_at is null;
    if not found then return false; end if;
    update public.whatsapp_accounts set enabled=true where organization_id=org and waba_id=account and sender_id=sender
      and display_number=phone and not sandbox and not enabled and not send_enabled;
    if not found then raise exception 'Invalid binding'; end if;
    update public.wa_signup_sessions set state='connected',updated_at=now() where organization_id=org;
 elsif action_name='review' and s.state='activating' then
    update public.wa_signup_sessions set state='review',updated_at=now() where organization_id=org;
 elsif action_name='cancel' and s.state in ('open','checking') then
    update public.wa_signup_sessions set state='open',expires_at=now(),updated_at=now() where organization_id=org;
 else return false;
 end if;
 return true;
end $$;
revoke execute on function public.wa_signup_step(uuid,uuid,text,uuid,text,text,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.wa_signup_step(uuid,uuid,text,uuid,text,text,text,text,text,timestamptz) to service_role;
select pg_notify('pgrst','reload schema');
