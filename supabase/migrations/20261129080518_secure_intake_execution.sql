begin;

-- Preserve any intake customizations deployed after this migration was reviewed.
-- The two retry bodies are the historical replay order and the corrected live definition.
do $preflight$
declare
  item record;
  actual_hash text;
begin
  for item in select * from (values
    ('public.ingest_lead_capture_intake(jsonb)'::regprocedure, array['37c9c0769a7f16e6e4a4bdbb4c285921']),
    ('public.attempt_lead_capture_intake(uuid)'::regprocedure, array['612b0819e6fceaf01672dc21d73a9a7f']),
    ('public.retry_lead_capture_intakes(integer)'::regprocedure, array['bbc57be229304771da626123b8b40ca3','a20c1f4361431f01a9f75a1ea25274e4'])
  ) as expected(signature, hashes) loop
    select md5(replace(prosrc, chr(13), '')) into strict actual_hash
      from pg_proc where oid = item.signature;
    if not (actual_hash = any(item.hashes)) then
      raise exception 'Unexpected definition for %. Review the deployed function first.', item.signature;
    end if;
  end loop;
end
$preflight$;

create or replace function public.ingest_lead_capture_intake(
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_route_key text;
  normalized_idempotency_key text;
  supplied_key text;
  metadata_value jsonb;
  existing_record public.lead_capture_intake;
  inserted_record public.lead_capture_intake;
begin
  -- SECURITY DEFINER changes current_user. A direct maintenance connection
  -- may omit JWT claims, but a pooled API connection must supply the service claim.
  if auth.role() is distinct from 'service_role' and not (
    auth.role() is null
    and session_user in ('postgres', 'service_role')
    and coalesce(current_setting('role', true), 'none') in ('none', 'postgres', 'service_role')
  ) then
    raise exception 'Only service_role may ingest lead capture intake';
  end if;

  normalized_route_key := lower(
    btrim(coalesce(p_payload ->> 'route_key', ''))
  );

  if normalized_route_key = '' then
    raise exception 'A lead capture route key is required';
  end if;

  metadata_value := case
    when jsonb_typeof(p_payload -> 'metadata') = 'object'
      then p_payload -> 'metadata'
    else '{}'::jsonb
  end;

  supplied_key := nullif(
    btrim(
      coalesce(
        p_payload ->> 'idempotency_key',
        metadata_value ->> 'idempotency_key',
        metadata_value ->> 'submission_id'
      )
    ),
    ''
  );

  normalized_idempotency_key := coalesce(
    supplied_key,
    public.lead_capture_fallback_idempotency_key(
      normalized_route_key,
      p_payload ->> 'phone',
      p_payload ->> 'preferred_project',
      now()
    )
  );

  metadata_value := metadata_value || jsonb_strip_nulls(
    jsonb_build_object(
      'idempotency_key', normalized_idempotency_key,
      'idempotency_source',
        case
          when supplied_key is not null then 'provided'
          when normalized_idempotency_key is not null then 'daily_phone_project_fallback'
          else null
        end
    )
  );

  if normalized_idempotency_key is not null then
    select *
    into existing_record
    from public.lead_capture_intake
    where route_key = normalized_route_key
      and idempotency_key = normalized_idempotency_key
    order by received_at asc
    limit 1;

    if found then
      return jsonb_build_object(
        'intake_id', existing_record.id,
        'status', existing_record.processing_status,
        'lead_id', existing_record.processed_lead_id,
        'duplicate', true
      );
    end if;
  end if;

  begin
    insert into public.lead_capture_intake (
      route_key,
      idempotency_key,
      full_name,
      phone,
      preferred_project,
      preferred_location,
      campaign_name,
      utm_source,
      utm_medium,
      utm_campaign,
      utm_term,
      utm_content,
      landing_page_url,
      referrer_url,
      source,
      medium,
      campaign,
      metadata
    )
    values (
      normalized_route_key,
      normalized_idempotency_key,
      p_payload ->> 'full_name',
      p_payload ->> 'phone',
      p_payload ->> 'preferred_project',
      p_payload ->> 'preferred_location',
      p_payload ->> 'campaign_name',
      p_payload ->> 'utm_source',
      p_payload ->> 'utm_medium',
      p_payload ->> 'utm_campaign',
      p_payload ->> 'utm_term',
      p_payload ->> 'utm_content',
      p_payload ->> 'landing_page_url',
      p_payload ->> 'referrer_url',
      p_payload ->> 'source',
      p_payload ->> 'medium',
      p_payload ->> 'campaign',
      metadata_value
    )
    returning *
    into inserted_record;
  exception
    when unique_violation then
      select *
      into existing_record
      from public.lead_capture_intake
      where route_key = normalized_route_key
        and idempotency_key = normalized_idempotency_key
      order by received_at asc
      limit 1;

      if found then
        return jsonb_build_object(
          'intake_id', existing_record.id,
          'status', existing_record.processing_status,
          'lead_id', existing_record.processed_lead_id,
          'duplicate', true
        );
      end if;

      raise;
  end;

  select *
  into inserted_record
  from public.lead_capture_intake
  where id = inserted_record.id;

  return jsonb_build_object(
    'intake_id', inserted_record.id,
    'status', inserted_record.processing_status,
    'lead_id', inserted_record.processed_lead_id,
    'duplicate', false
  );
end;
$$;

create or replace function public.attempt_lead_capture_intake(
  p_intake_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  intake_record public.lead_capture_intake;
  route_record public.lead_capture_routes;
  target_lead_id uuid;
  attempt_number integer;
  failure_state text;
  failure_message text;
begin
  -- SECURITY DEFINER changes current_user. A direct maintenance connection
  -- may omit JWT claims, but a pooled API connection must supply the service claim.
  if auth.role() is distinct from 'service_role' and not (
    auth.role() is null
    and session_user in ('postgres', 'service_role')
    and coalesce(current_setting('role', true), 'none') in ('none', 'postgres', 'service_role')
  ) then
    raise exception 'Only service_role may process lead capture intake';
  end if;

  select *
  into intake_record
  from public.lead_capture_intake
  where id = p_intake_id
  for update;

  if not found then
    raise exception 'Lead capture intake record not found';
  end if;

  if intake_record.processed_lead_id is not null
    or intake_record.processing_status = 'processed' then
    return jsonb_build_object(
      'intake_id', intake_record.id,
      'status', 'processed',
      'lead_id', intake_record.processed_lead_id,
      'duplicate', true
    );
  end if;

  if intake_record.processing_attempts >= intake_record.max_processing_attempts then
    update public.lead_capture_intake
    set
      processing_status = 'failed',
      retry_after = null
    where id = intake_record.id;

    perform public.create_lead_capture_failure_notification(intake_record.id);

    return jsonb_build_object(
      'intake_id', intake_record.id,
      'status', 'failed',
      'lead_id', null,
      'duplicate', false
    );
  end if;

  attempt_number := intake_record.processing_attempts + 1;

  update public.lead_capture_intake
  set
    processing_status = 'processing',
    processing_attempts = attempt_number,
    last_attempt_at = now(),
    retry_after = null,
    failure_code = null,
    failure_detail = null
  where id = intake_record.id;

  begin
    select *
    into route_record
    from public.lead_capture_routes
    where route_key = intake_record.route_key
      and is_active = true
    for share;

    if not found then
      raise exception using
        errcode = 'P0001',
        message = 'No active SalesSetu lead capture route matches this key';
    end if;

    insert into public.leads (
      organization_id,
      lead_source_id,
      full_name,
      phone,
      preferred_project,
      preferred_location,
      campaign_name,
      utm_source,
      utm_medium,
      utm_campaign,
      utm_term,
      utm_content,
      landing_page_url,
      referrer_url,
      external_provider,
      custom_fields,
      metadata
    )
    values (
      route_record.organization_id,
      route_record.lead_source_id,
      nullif(btrim(intake_record.full_name), ''),
      nullif(btrim(intake_record.phone), ''),
      nullif(btrim(intake_record.preferred_project), ''),
      nullif(btrim(intake_record.preferred_location), ''),
      coalesce(
        nullif(btrim(intake_record.campaign_name), ''),
        nullif(btrim(intake_record.campaign), ''),
        nullif(btrim(intake_record.utm_campaign), '')
      ),
      nullif(btrim(intake_record.utm_source), ''),
      nullif(btrim(intake_record.utm_medium), ''),
      nullif(btrim(intake_record.utm_campaign), ''),
      nullif(btrim(intake_record.utm_term), ''),
      nullif(btrim(intake_record.utm_content), ''),
      nullif(btrim(intake_record.landing_page_url), ''),
      nullif(btrim(intake_record.referrer_url), ''),
      'n8n_sales_lead_attribution',
      jsonb_strip_nulls(
        jsonb_build_object(
          'source', nullif(btrim(intake_record.source), ''),
          'medium', nullif(btrim(intake_record.medium), ''),
          'campaign', nullif(btrim(intake_record.campaign), '')
        )
      ),
      intake_record.metadata
        || jsonb_build_object(
          'capture_route_key', route_record.route_key,
          'capture_intake_id', intake_record.id,
          'captured_via', 'n8n',
          'idempotency_key', intake_record.idempotency_key
        )
    )
    returning id
    into target_lead_id;

    update public.lead_capture_intake
    set
      route_key = route_record.route_key,
      processed_lead_id = target_lead_id,
      processed_at = now(),
      processing_status = 'processed',
      retry_after = null,
      failure_code = null,
      failure_detail = null
    where id = intake_record.id;

    return jsonb_build_object(
      'intake_id', intake_record.id,
      'status', 'processed',
      'lead_id', target_lead_id,
      'duplicate', false
    );
  exception
    when others then
      get stacked diagnostics
        failure_state = returned_sqlstate,
        failure_message = message_text;

      update public.lead_capture_intake
      set
        processing_status = case
          when attempt_number >= max_processing_attempts then 'failed'
          else 'retryable'
        end,
        retry_after = case
          when attempt_number >= max_processing_attempts then null
          else now() + make_interval(
            mins => least(30, power(2, greatest(attempt_number - 1, 0))::integer)
          )
        end,
        failure_code = failure_state,
        failure_detail = left(failure_message, 1000)
      where id = intake_record.id;

      begin
        perform public.create_lead_capture_failure_notification(
          intake_record.id
        );
      exception
        when others then
          raise warning
            'Lead capture failure notification could not be created: %',
            SQLERRM;
      end;

      return jsonb_build_object(
        'intake_id', intake_record.id,
        'status', case
          when attempt_number >= intake_record.max_processing_attempts
            then 'failed'
          else 'retryable'
        end,
        'lead_id', null,
        'duplicate', false,
        'failure_code', failure_state
      );
  end;
end;
$$;

create or replace function public.retry_lead_capture_intakes(
  p_limit integer default 25
)
returns table (
  intake_id uuid,
  processing_status text,
  processed_lead_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  intake_id_value uuid;
  result jsonb;
begin
  -- SECURITY DEFINER changes current_user. A direct maintenance connection
  -- may omit JWT claims, but a pooled API connection must supply the service claim.
  if auth.role() is distinct from 'service_role' and not (
    auth.role() is null
    and session_user in ('postgres', 'service_role')
    and coalesce(current_setting('role', true), 'none') in ('none', 'postgres', 'service_role')
  ) then
    raise exception 'Only service_role may retry lead capture intake';
  end if;

  for intake_id_value in
    select intake.id
    from public.lead_capture_intake as intake
    where intake.processing_status in ('pending', 'retryable')
      and intake.processed_lead_id is null
      and (
        intake.retry_after is null
        or intake.retry_after <= now()
      )
    order by intake.received_at asc
    limit greatest(1, least(coalesce(p_limit, 25), 100))
    for update skip locked
  loop
    result := public.attempt_lead_capture_intake(intake_id_value);

    return query
    select
      intake_id_value,
      result ->> 'status',
      nullif(result ->> 'lead_id', '')::uuid;
  end loop;
end;
$$;

revoke execute on function
  public.ingest_lead_capture_intake(jsonb),
  public.attempt_lead_capture_intake(uuid),
  public.retry_lead_capture_intakes(integer),
  public.enqueue_lead_capture_intake_processing()
from public, anon, authenticated;

grant execute on function
  public.ingest_lead_capture_intake(jsonb),
  public.attempt_lead_capture_intake(uuid),
  public.retry_lead_capture_intakes(integer)
to service_role;

commit;
