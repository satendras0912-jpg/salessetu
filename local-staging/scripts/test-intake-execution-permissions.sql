-- Run in the disposable replay database after applying the candidate migration.
\set ON_ERROR_STOP on
begin;

do $$
declare
  fn regprocedure;
begin
  foreach fn in array array[
    'public.ingest_lead_capture_intake(jsonb)'::regprocedure,
    'public.attempt_lead_capture_intake(uuid)'::regprocedure,
    'public.retry_lead_capture_intakes(integer)'::regprocedure,
    'public.enqueue_lead_capture_intake_processing()'::regprocedure
  ] loop
    if has_function_privilege('anon', fn, 'execute')
       or has_function_privilege('authenticated', fn, 'execute') then
      raise exception 'Unexpected public client access to %', fn;
    end if;
    if fn <> 'public.enqueue_lead_capture_intake_processing()'::regprocedure
       and not has_function_privilege('service_role', fn, 'execute') then
      raise exception 'Missing service permission on %', fn;
    end if;
  end loop;
  if has_table_privilege('anon', 'public.lead_capture_intake', 'insert')
     or has_table_privilege('authenticated', 'public.lead_capture_intake', 'insert') then
    raise exception 'Unexpected direct public client intake write permission';
  end if;
end $$;

-- Exercise a trusted direct database connection (no JWT). Both a newly
-- inserted item and a queued retry must reach a lead in the expected tenant.
insert into public.organizations(id, name, slug, organization_type)
values ('1d6c4444-0000-4000-8000-000000000099','CI Intake Test','ci-intake-test','brokerage');
insert into public.lead_capture_routes(route_key, display_name, organization_id)
values ('ci-internal-intake','Synthetic route','1d6c4444-0000-4000-8000-000000000099');
select set_config('request.jwt.claims','{}',true), set_config('request.jwt.claim.role','',true);
do $$ begin
  if auth.role() is not null then raise exception 'Expected a connection without a JWT'; end if;
end $$;
insert into public.lead_capture_intake(id, route_key, full_name, phone)
values ('3d6c4444-0000-4000-8000-000000000001','ci-internal-intake','Synthetic Trigger','9999000091');
-- Prepare a pending row, then restore the normal trigger before running the worker.
alter table public.lead_capture_intake disable trigger lead_capture_intake_enqueue_processing;
insert into public.lead_capture_intake(id, route_key, full_name, phone)
values ('3d6c4444-0000-4000-8000-000000000002','ci-internal-intake','Synthetic Retry','9999000092');
alter table public.lead_capture_intake enable trigger lead_capture_intake_enqueue_processing;
do $$
declare
  processed integer;
begin
  if not exists (
    select from public.retry_lead_capture_intakes(25) r
    where r.intake_id = '3d6c4444-0000-4000-8000-000000000002'
      and r.processing_status = 'processed' and r.processed_lead_id is not null
  ) then raise exception 'Retry failed to return a processed receipt'; end if;
  select count(distinct l.id) into processed
  from public.lead_capture_intake i join public.leads l on l.id = i.processed_lead_id
  where i.route_key = 'ci-internal-intake' and i.processing_status = 'processed'
    and l.organization_id = '1d6c4444-0000-4000-8000-000000000099';
  if processed <> 2 then raise exception 'Expected two processed synthetic leads, got %', processed; end if;
end $$;

-- Match the PostgREST connection identity. Its selected API role alone
-- must not qualify it for the JWT-free direct-maintenance path.
set local session authorization authenticator;
set local role service_role;
do $$ begin
  if session_user <> 'authenticator' or current_user <> 'service_role' or auth.role() is not null then
    raise exception 'Wrong API connection context';
  end if;
  begin
    perform public.retry_lead_capture_intakes(1);
    raise exception 'Missing service claim was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Only service_role may retry lead capture intake' then raise; end if;
  end;
end $$;
rollback;
