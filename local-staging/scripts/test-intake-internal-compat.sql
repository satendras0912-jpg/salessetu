-- Disposable CI database only. The transaction and its synthetic records are rolled back.
\set ON_ERROR_STOP on
begin;
insert into public.organizations(id,name,slug,organization_type)
values ('1d6c4444-0000-4000-8000-000000000099','CI Compatibility Tenant','ci-compatibility-tenant','brokerage');
insert into public.lead_capture_routes(route_key,display_name,organization_id)
values ('ci-compat-route','CI Compatibility','1d6c4444-0000-4000-8000-000000000099');
select set_config('request.jwt.claims','{}',true);
select set_config('request.jwt.claim.role','',true);
select set_config('test.expect_guard', :'expect_guard', true);
do $$
declare failure text; saved_status text;
begin
  if auth.role() is not null then raise exception 'Expected null JWT role'; end if;
  begin
    insert into public.lead_capture_intake(id,route_key,full_name,phone)
      values ('3d6c4444-0000-4000-8000-000000000001','ci-compat-route','Synthetic Trigger','9999000091');
  exception when others then failure := sqlerrm; end;
  if current_setting('test.expect_guard') = 'true' then
    if failure is distinct from 'Only service_role may process lead capture intake' then
      raise exception 'Expected hardened trigger guard rejection, got %', coalesce(failure,'success');
    end if;
    raise notice 'OBSERVED: null-JWT direct insertion rejected by hardened trigger';
  else
    if failure is not null then raise exception 'Baseline direct insertion failed: %',failure; end if;
    select processing_status into saved_status from public.lead_capture_intake
      where id = '3d6c4444-0000-4000-8000-000000000001';
    if saved_status is distinct from 'processed' then
      raise exception 'Baseline trigger did not process intake: %',saved_status;
    end if;
    raise notice 'OBSERVED: null-JWT direct insertion processed by baseline trigger';
  end if;
end $$;
-- Seed a pending item without invoking the trigger, to exercise retry independently.
alter table public.lead_capture_intake disable trigger lead_capture_intake_enqueue_processing;
insert into public.lead_capture_intake(id,route_key,full_name,phone)
values ('3d6c4444-0000-4000-8000-000000000002','ci-compat-route','Synthetic Retry','9999000092');
alter table public.lead_capture_intake enable trigger lead_capture_intake_enqueue_processing;
do $$
declare failure text; saved_status text;
begin
  begin
    perform * from public.retry_lead_capture_intakes(25);
  exception when others then failure := sqlerrm; end;
  if current_setting('test.expect_guard') = 'true' then
    if failure is distinct from 'Only service_role may process lead capture intake' then
      raise exception 'Expected hardened retry guard rejection, got %',coalesce(failure,'success');
    end if;
    raise notice 'OBSERVED: null-JWT retry rejected by hardened attempt function';
  else
    if failure is not null then raise exception 'Baseline retry failed: %',failure; end if;
    select processing_status into saved_status from public.lead_capture_intake
      where id = '3d6c4444-0000-4000-8000-000000000002';
    if saved_status is distinct from 'processed' then
      raise exception 'Baseline retry did not process intake: %',saved_status;
    end if;
    raise notice 'OBSERVED: null-JWT retry processed by baseline functions';
  end if;
end $$;
rollback;
