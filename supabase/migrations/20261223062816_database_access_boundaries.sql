-- Align existing application grants with the explicit contracts in historical migrations.
-- Scope: postgres-owned public SECURITY DEFINER functions, excluding extensions.
-- No change to global Postgres defaults, managed schemas or service-role permissions.
begin;
set local lock_timeout = '5s';
set local search_path = pg_catalog;

do $access$
declare
  f record;
  signature text;
  -- Exact signatures only. These legacy public contracts require separate review
  -- before changing their consumers. Never add privileges that were already removed.
  public_contracts constant text[] := array[
    'public.accept_customer_portal_invitation(text,uuid)',
    'public.check_api_rate_limit(text,text,uuid)',
    'public.get_admin_maintenance_status(uuid,text,text)',
    'public.get_mobile_app_update_status(uuid,text,text,text)',
    'public.ingest_inbound_message_v2(uuid,uuid,uuid,text,text,jsonb,text,text,timestamp with time zone,text,uuid,text,text,jsonb)',
    'public.ingest_inbound_webhook(text,text,jsonb,jsonb,uuid,uuid,text,text,text,text,inet,text,text,jsonb)',
    'public.record_communication_delivery_event_v2(uuid,text,text,text,jsonb,timestamp with time zone)',
    'public.submit_security_governance_privacy_request(uuid,text,text,text,text,text,text,text,uuid,text,jsonb,timestamp with time zone,jsonb)',
    'public.validate_api_key(text,text[])',
    'public.validate_document_share(text,text,inet,text)'
  ];
  -- Explicit service-only grants from clean replay, plus internal queue and scheduled jobs.
  worker_contracts constant text[] := array[
    'public.acquire_automation_lock(text,text,uuid,integer,jsonb)',
    'public.attempt_lead_capture_intake(uuid)',
    'public.authenticate_feature_sdk_client(text)',
    'public.authorize_ai_call_dispatch(uuid)',
    'public.claim_ai_task(text,uuid,integer)',
    'public.claim_analytics_refresh_job(text,uuid,integer)',
    'public.claim_assignment_event(text,text,uuid,integer)',
    'public.claim_assignment_request(text,uuid,integer)',
    'public.claim_automation_job_v2(text,uuid,integer)',
    'public.claim_automation_node_execution(text,text,uuid,integer)',
    'public.claim_automation_run(text,uuid,integer)',
    'public.claim_billing_webhook(text,text,integer)',
    'public.claim_communication_event(text,text,uuid,integer)',
    'public.claim_communication_message(text,text,uuid,integer)',
    'public.claim_communication_message_job_v2(text,uuid,integer)',
    'public.claim_document_processing_job(text,text,uuid,integer)',
    'public.claim_enterprise_workflow_job(text,uuid,integer)',
    'public.claim_feature_configuration_event(text,text,integer)',
    'public.claim_integration_sync_job(text,uuid,integer)',
    'public.claim_lead_validation_event(text,text,uuid,integer)',
    'public.claim_lead_validation_retry(text,uuid,integer)',
    'public.claim_mobile_sync(text,uuid,integer)',
    'public.claim_notification_delivery_attempt(text,text,uuid,integer)',
    'public.claim_notification_event(text,text,uuid,integer)',
    'public.claim_observability_alert_evaluation_job(text,uuid,integer)',
    'public.claim_onboarding_event(text,text,integer)',
    'public.claim_onboarding_provisioning_task(text,text,integer)',
    'public.claim_platform_integration_event(text,text,integer)',
    'public.claim_reporting_execution_job(text,uuid,integer)',
    'public.claim_resilience_backup_job(text,uuid,integer)',
    'public.claim_resilience_failover_job(text,uuid,integer)',
    'public.claim_resilience_restore_job(text,uuid,integer)',
    'public.claim_webhook_delivery(text,uuid,integer)',
    'public.cleanup_lead_validation_history(interval,interval,integer)',
    'public.complete_ai_call_attempt(uuid,text,text,integer,text,numeric,text,jsonb,text,text,jsonb)',
    'public.complete_ai_task(uuid,text,jsonb,integer)',
    'public.complete_analytics_refresh_job(uuid,text,jsonb)',
    'public.complete_api_idempotency_key(uuid,integer,jsonb,jsonb)',
    'public.complete_assignment_event(uuid,text)',
    'public.complete_automation_job_v2(uuid,text,jsonb)',
    'public.complete_automation_node_execution(uuid,text,jsonb,text)',
    'public.complete_billing_webhook(uuid,text,text,jsonb)',
    'public.complete_communication_event(uuid,text)',
    'public.complete_communication_message_job_v2(uuid,text,text,text,jsonb)',
    'public.complete_document_processing_job(uuid,text,jsonb)',
    'public.complete_enterprise_workflow_job(uuid,text,jsonb)',
    'public.complete_feature_configuration_event(uuid,text,jsonb)',
    'public.complete_integration_sync_job(uuid,text,integer,integer,integer,integer,integer,jsonb)',
    'public.complete_lead_validation_event(uuid,text,integer,jsonb)',
    'public.complete_mobile_sync(uuid,text,uuid,text,jsonb)',
    'public.complete_notification_event(uuid,text)',
    'public.complete_observability_alert_evaluation_job(uuid,text,jsonb)',
    'public.complete_onboarding_event(uuid,text,jsonb)',
    'public.complete_onboarding_member_access(uuid,boolean,text,jsonb)',
    'public.complete_onboarding_provisioning_task(uuid,text,jsonb,text)',
    'public.complete_platform_integration_event(uuid,text,jsonb)',
    'public.complete_reporting_execution_job(uuid,text,integer,bigint,jsonb)',
    'public.complete_resilience_backup_job(uuid,text,jsonb,bigint,bigint,bigint,text,text,boolean)',
    'public.complete_resilience_failover_job(uuid,text,jsonb,jsonb,text,text,bigint,boolean)',
    'public.complete_resilience_restore_job(uuid,text,text,jsonb,bigint,bigint,boolean)',
    'public.complete_webhook_delivery(uuid,text,integer,jsonb,text,bigint)',
    'public.create_deal_from_qualified_visit(uuid,uuid,uuid,uuid,text,numeric,timestamp with time zone,text)',
    'public.create_default_onboarding_workspace(uuid,uuid)',
    'public.create_inbound_communication_message(uuid,text,text,text,uuid,text,text,uuid,jsonb)',
    'public.create_lead_capture_failure_notification(uuid)',
    'public.create_onboarding_owner_member(uuid,uuid)',
    'public.create_reporting_output(uuid,text,text,text,text,bigint,text,uuid,timestamp with time zone,jsonb)',
    'public.decide_tenant_onboarding_request(uuid,text,text,jsonb)',
    'public.escalate_overdue_lead_validation_reviews(uuid,integer)',
    'public.fail_automation_job_v2(uuid,text,text,text,jsonb)',
    'public.fail_automation_node_execution(uuid,text,text,text,jsonb,integer)',
    'public.fail_billing_webhook(uuid,text,text,text,jsonb)',
    'public.fail_communication_message_job_v2(uuid,text,text,text,jsonb)',
    'public.fail_enterprise_workflow_job(uuid,text,text,text,jsonb)',
    'public.fail_feature_configuration_event(uuid,text,text,text,jsonb)',
    'public.fail_lead_validation_event(uuid,text,text,text,jsonb,integer)',
    'public.fail_observability_alert_evaluation_job(uuid,text,text,text,jsonb)',
    'public.fail_onboarding_event(uuid,text,text,text,jsonb)',
    'public.fail_onboarding_provisioning_task(uuid,text,text,text,jsonb)',
    'public.fail_platform_integration_event(uuid,text,text,text,jsonb)',
    'public.fail_resilience_backup_job(uuid,text,text,text,jsonb)',
    'public.fail_resilience_restore_job(uuid,text,text,text,jsonb,boolean)',
    'public.handoff_notification_to_communication(uuid)',
    'public.ingest_ai_call_webhook_event(uuid,text,jsonb,jsonb,text,text,timestamp with time zone,boolean)',
    'public.ingest_billing_webhook(text,text,text,jsonb,jsonb,uuid,uuid,boolean,text,text,text)',
    'public.ingest_lead_capture_intake(jsonb)',
    'public.initialize_automation_run(uuid)',
    'public.initialize_onboarding_activation_checks(uuid,uuid)',
    'public.initialize_onboarding_checklist(uuid,uuid)',
    'public.mark_ai_call_initiated(uuid,text,jsonb,text)',
    'public.mark_communication_message_failed(uuid,text,text,jsonb,integer)',
    'public.mark_communication_message_sent(uuid,text,text,jsonb)',
    'public.platform_add_validation_result(uuid,uuid,text,text,boolean,text,numeric,text,text,text,integer,text,jsonb)',
    'public.process_assignment_sla_breaches(uuid,integer)',
    'public.process_audit_retention(uuid,integer)',
    'public.process_automation_event(uuid)',
    'public.process_claimed_lead_validation_retry(uuid,text)',
    'public.process_due_follow_up_reminders(uuid,integer)',
    'public.process_notification_escalations(uuid,integer)',
    'public.provision_onboarding_billing(uuid,uuid)',
    'public.provision_tenant_onboarding(uuid,text)',
    'public.publish_billing_event(uuid,text,jsonb,text,text,uuid,integer,text,text,text,timestamp with time zone)',
    'public.publish_feature_configuration_event(uuid,uuid,text,jsonb,text,text,uuid,integer,text,text,text,timestamp with time zone)',
    'public.publish_platform_integration_event(uuid,text,jsonb,text,text,uuid,integer,text,text,text,timestamp with time zone)',
    'public.queue_communication_campaign_recipient(uuid)',
    'public.refresh_analytics_materialized_views()',
    'public.refresh_lead_next_follow_up(uuid,uuid)',
    'public.refresh_onboarding_provisioning_run(uuid)',
    'public.refresh_platform_module_status(integer)',
    'public.release_automation_lock(text,text)',
    'public.release_expired_automation_locks()',
    'public.release_expired_lead_validation_locks()',
    'public.release_expired_notification_locks()',
    'public.reset_assignment_agent_counters()',
    'public.retry_lead_capture_intakes(integer)',
    'public.start_resilience_backup_job(uuid,text,timestamp with time zone,text,text)',
    'public.sync_billing_subscription_license(uuid)',
    'public.sync_platform_component_expectations()',
    'public.update_communication_delivery_status(uuid,text,text,text,timestamp with time zone,jsonb)',
    'public.update_notification_delivery_status(uuid,text,text,text,jsonb,text,text,jsonb)',
    'public.claim_privacy_event(text,text,integer)',
    'public.claim_privacy_request_task(text,text,integer)',
    'public.claim_privacy_retention_job(text,integer)',
    'public.complete_privacy_event(uuid,text,jsonb)',
    'public.complete_privacy_request_task(uuid,text,jsonb)',
    'public.enqueue_ai_call_dispatch()',
    'public.expire_booking_inventory_reservations()',
    'public.initialize_privacy_request_tasks(uuid)',
    'public.publish_privacy_event(uuid,uuid,text,jsonb,text,text,uuid,integer,text,text,text,timestamp with time zone)',
    'public.refresh_booking_reservation_alerts()',
    'public.run_fk_integrity_audit_batch(integer)',
    'public.start_fk_integrity_audit()'
  ];
  prior_member boolean;
  prior_worker boolean;
  prior_anon boolean;
  internal_only boolean;
begin
  for f in
    select p.oid, p.prorettype, p.proname, pg_catalog.oidvectortypes(p.proargtypes) args
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      and p.prosecdef and p.proowner = 'postgres'::regrole
      and not exists (select from pg_depend d where d.classid='pg_proc'::regclass
        and d.objid=p.oid and d.deptype='e')
    order by p.oid
  loop
    signature := format('public.%I(%s)', f.proname, replace(f.args, ', ', ','));
    if signature = any(public_contracts) then continue; end if;
    internal_only := f.prorettype = 'trigger'::regtype or signature = any(worker_contracts);
    prior_member := has_function_privilege('authenticated', f.oid, 'EXECUTE');
    prior_worker := has_function_privilege('service_role', f.oid, 'EXECUTE');
    prior_anon := has_function_privilege('anon', f.oid, 'EXECUTE');

    if prior_anon or (internal_only and prior_member) then
      execute format('revoke execute on function %s from public, anon', f.oid::regprocedure);
      if internal_only then
        execute format('revoke execute on function %s from authenticated', f.oid::regprocedure);
      elsif prior_member and not has_function_privilege('authenticated', f.oid, 'EXECUTE') then
        execute format('grant execute on function %s to authenticated', f.oid::regprocedure);
      end if;
      if prior_worker and not has_function_privilege('service_role', f.oid, 'EXECUTE') then
        execute format('grant execute on function %s to service_role', f.oid::regprocedure);
      end if;
    end if;

    if has_function_privilege('anon', f.oid, 'EXECUTE')
       or has_function_privilege('authenticated', f.oid, 'EXECUTE') <> (prior_member and not internal_only)
       or has_function_privilege('service_role', f.oid, 'EXECUTE') <> prior_worker then
      raise exception 'Unexpected function grants after hardening %', signature;
    end if;
  end loop;
end $access$;

-- No tenant filter is possible on direct reads from the materialized aggregate.
-- The other relations have RLS enabled and no client policies. Keep them internal.
revoke all privileges on table
  public.analytics_mv_daily_org_summary,
  public.ai_call_dispatch_scheduler_settings,
  public.ai_call_dispositions,
  public.ai_prompt_versions,
  public.communication_template_variables,
  public.lead_capture_intake
from public, anon, authenticated;

do $tables$
declare relation regclass;
begin
  foreach relation in array array[
    'public.analytics_mv_daily_org_summary'::regclass, 'public.ai_call_dispatch_scheduler_settings'::regclass,
    'public.ai_call_dispositions'::regclass, 'public.ai_prompt_versions'::regclass,
    'public.communication_template_variables'::regclass, 'public.lead_capture_intake'::regclass
  ] loop
    if has_any_column_privilege('anon', relation, 'SELECT,INSERT,UPDATE,REFERENCES')
       or has_any_column_privilege('authenticated', relation, 'SELECT,INSERT,UPDATE,REFERENCES')
       or not has_table_privilege('service_role', relation, 'SELECT') then
      raise exception 'Unexpected internal relation permissions for %', relation;
    end if;
  end loop;
end $tables$;

-- Preserve the existing SECURITY DEFINER membership helpers (RLS recursion boundary).
-- An organization suspension must take effect on the next database statement.


create or replace function public.is_organization_member(requested_organization_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.organization_members m join public.organizations o on o.id=m.organization_id
    where m.organization_id=requested_organization_id and m.user_id=(select auth.uid())
      and m.membership_status='active' and o.status='active'
  );
$$;

create or replace function public.is_organization_owner(requested_organization_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.organization_members m join public.organizations o on o.id=m.organization_id
    where m.organization_id=requested_organization_id and m.user_id=(select auth.uid())
      and m.membership_status='active' and m.is_owner and o.status='active'
  );
$$;

create or replace function public.has_organization_permission(
  requested_organization_id uuid, requested_permission_code text
)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.organization_members m join public.organizations o on o.id=m.organization_id
    where m.organization_id=requested_organization_id and m.user_id=(select auth.uid())
      and m.membership_status='active' and o.status='active'
      and (m.is_owner or exists (
        select 1 from public.member_roles mr
          join public.role_permissions rp on rp.role_id=mr.role_id
          join public.permissions p on p.id=rp.permission_id
        where mr.organization_member_id=m.id and p.code=requested_permission_code
      ))
  );
$$;

create or replace function public.get_member_organization_id(requested_organization_member_id uuid)
returns uuid language sql stable security definer set search_path='' as $$
  select m.organization_id from public.organization_members m
    where m.id=requested_organization_member_id and public.is_organization_member(m.organization_id);
$$;

-- Retain existing agent/owner/assignee predicates. A self-read policy alone cannot
-- extend access beyond a membership, including after an agent is removed.
do $policies$
declare rel text;
begin
  foreach rel in array array[
    'leads','lead_sources','lead_assignments','assignment_agent_profiles',
    'lead_manual_validation_reviews','lead_manual_validation_audits','lead_manual_validation_overrides',
    'follow_up_tasks','site_visits','deals','notification_inbox',
    'ai_call_jobs','ai_call_attempts','ai_call_qualification_results',
    'ai_call_consents','ai_call_provider_connections'
  ] loop
    if not exists(select 1 from pg_class c where c.oid=format('public.%I',rel)::regclass and c.relrowsecurity)
      then raise exception 'Expected tenant relation with RLS %',rel; end if;
    execute format('create policy active_workspace_required on public.%I as restrictive
      for all to authenticated using (public.is_organization_member(organization_id))
      with check (public.is_organization_member(organization_id))',rel);
  end loop;
end $policies$;
select pg_notify('pgrst','reload schema');
commit;
