-- Save a buyer's preferred time in the same transaction as the existing intake.
create function public.ingest_kavyarpit_site_visit_request(p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  requested text := p_payload #>> '{metadata,requested_visit_at}';
  receipt jsonb;
  saved public.lead_capture_intake;
begin
  if p_payload ->> 'route_key' is distinct from 'kavyarpit-web'
    or p_payload ->> 'source' is distinct from 'kavyarpit_buyer_consultation'
    or p_payload #> '{metadata,consent}' is distinct from 'true'::jsonb
    or p_payload #>> '{metadata,site_visit_interest}' is distinct from 'Yes'
    or coalesce(btrim(p_payload ->> 'preferred_project'), '') in ('', 'undecided')
    or coalesce(p_payload ->> 'idempotency_key', '') !~ '^[0-9a-f]{64}$'
    or coalesce(requested, '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:00[.]000Z$'
  then
    raise exception 'Invalid website site visit request';
  end if;

  receipt := public.ingest_lead_capture_intake(
    jsonb_set(p_payload, '{metadata,request_kind}', '"website_site_visit"')
  );
  select * into strict saved from public.lead_capture_intake
  where id = (receipt ->> 'intake_id')::uuid and route_key = 'kavyarpit-web'
    and source = 'kavyarpit_buyer_consultation'
    and preferred_project = p_payload ->> 'preferred_project'
    and metadata ->> 'request_kind' = 'website_site_visit'
    and metadata ->> 'requested_visit_at' = requested;
  if requested::timestamptz <= now() and (receipt ->> 'duplicate')::boolean is false then
    raise exception 'Choose a future site visit time';
  end if;
  return receipt || jsonb_build_object('requested_visit_at', saved.metadata ->> 'requested_visit_at');
end;
$$;
revoke all on function public.ingest_kavyarpit_site_visit_request(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_kavyarpit_site_visit_request(jsonb) to service_role;

create unique index site_visits_website_intake_idx
  on public.site_visits (organization_id, (metadata ->> 'website_request_intake_id'))
  where metadata ? 'website_request_intake_id';

create function public.route_approved_website_visit_request()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.site_visits (
    organization_id, lead_id, assigned_agent_id, created_by, project_name,
    title, scheduled_start_at, timezone, status, confirmation_status, visit_type, is_automated, metadata
  )
  select l.organization_id, l.id, l.assigned_to, new.reviewed_by, i.preferred_project,
    'Website visit request · ' || i.preferred_project,
    (i.metadata ->> 'requested_visit_at')::timestamptz, 'Asia/Kolkata',
    'draft', 'pending', 'physical', true, jsonb_build_object('website_request_intake_id', i.id)
  from public.leads l
  join public.lead_capture_routes r on r.organization_id = l.organization_id
    and r.route_key = 'kavyarpit-web' and r.metadata ->> 'website' = 'https://kavyarpitrealty.com'
  join public.lead_capture_intake i on i.route_key = r.route_key
    and i.processed_lead_id = l.id and i.id::text = l.metadata ->> 'capture_intake_id'
    and i.source = 'kavyarpit_buyer_consultation' and i.processing_status = 'processed'
    and i.metadata @> '{"request_kind":"website_site_visit","consent":true,"site_visit_interest":"Yes"}'
  where l.id = new.lead_id and l.organization_id = new.organization_id and l.deleted_at is null
  on conflict (organization_id, (metadata ->> 'website_request_intake_id'))
    where metadata ? 'website_request_intake_id' do nothing;
  return new;
end;
$$;
revoke all on function public.route_approved_website_visit_request() from public, anon, authenticated;

-- Same-event AFTER triggers run in name order. Read the lead assignment after
-- route_approved_consultation_callback has preserved or assigned the agent.
create trigger route_approved_website_visit_request
  after insert or update of decision on public.lead_manual_validation_reviews
  for each row when (new.decision = 'approved')
  execute function public.route_approved_website_visit_request();
