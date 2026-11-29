-- First callback for consultations submitted through Kavyarpit's main website.
-- The review RPC locks the lead and upserts the review in one transaction.
create unique index follow_up_tasks_first_website_callback_idx
  on public.follow_up_tasks (organization_id, lead_id)
  where metadata ->> 'automation' = 'kavyarpit_consultation_first_callback';

create function public.route_approved_consultation_callback()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  target_lead public.leads;
  agent public.assignment_agent_profiles;
  task_id uuid;
  assignment_id uuid;
  due_time timestamptz := new.reviewed_at + interval '15 minutes';
  task_marker constant text := 'kavyarpit_consultation_first_callback';
begin
  -- Require the processed intake and its organization-owned route, rather
  -- than trusting a lead's campaign text or a client-provided URL.
  select l.* into target_lead
  from public.leads l
  join public.lead_capture_routes r on r.organization_id = l.organization_id
    and r.route_key = 'kavyarpit-web'
    and r.metadata ->> 'website' = 'https://kavyarpitrealty.com'
  join public.lead_capture_intake i on i.route_key = r.route_key
    and i.id::text = l.metadata ->> 'capture_intake_id'
    and i.processed_lead_id = l.id and i.processing_status = 'processed'
    and i.source = 'kavyarpit_buyer_consultation'
  where l.id = new.lead_id and l.organization_id = new.organization_id
    and l.deleted_at is null
  for update of l;
  if not found then
    return new;
  end if;

  if exists (select 1 from public.follow_up_tasks
             where organization_id = new.organization_id and lead_id = new.lead_id
               and metadata ->> 'automation' = task_marker) then
    return new;
  end if;

  select a.* into strict agent
  from public.assignment_agent_profiles a
  join public.organization_members m on m.organization_id = a.organization_id
    and m.user_id = a.user_id and m.membership_status = 'active'
  where a.organization_id = new.organization_id and a.agent_code = 'KRV-002'
    and a.status = 'active'
  for update of a;

  insert into public.follow_up_tasks (
    organization_id, lead_id, assigned_to, title, follow_up_type,
    status, priority, due_at, metadata, created_by
  ) values (
    new.organization_id, new.lead_id, agent.user_id, 'Website consultation: first callback',
    'call', 'pending', 'normal', due_time,
    jsonb_build_object('automation', task_marker, 'review_id', new.id), new.reviewed_by
  ) on conflict (organization_id, lead_id)
      where metadata ->> 'automation' = 'kavyarpit_consultation_first_callback'
      do nothing returning id into task_id;

  -- Preserve an existing assignment when a reviewer has already routed a lead.
  if task_id is null or target_lead.assigned_to is not null then
    return new;
  end if;

  insert into public.lead_assignments (
    organization_id, lead_id, agent_profile_id, assigned_user_id, assignment_type,
    strategy, status, response_due_at, assignment_reason, assignment_context
  ) values (
    new.organization_id, new.lead_id, agent.id, agent.user_id, 'automatic',
    'website_callback', 'assigned', due_time, 'Approved website consultation',
    jsonb_build_object('review_id', new.id, 'task_id', task_id)
  ) on conflict (organization_id, lead_id)
      where status in ('assigned', 'accepted', 'active') do nothing
    returning id into assignment_id;

  if assignment_id is not null then
    update public.assignment_agent_profiles
    set current_open_leads = current_open_leads + 1, assigned_today = assigned_today + 1,
        assigned_this_hour = assigned_this_hour + 1, last_assigned_at = now()
    where id = agent.id;

    update public.leads
    set assigned_to = agent.user_id, assigned_by = new.reviewed_by,
        assignment_due_at = due_time,
        assignment_metadata = coalesce(assignment_metadata, '{}'::jsonb) ||
          jsonb_build_object('assignment_id', assignment_id, 'strategy', 'website_callback')
    where id = target_lead.id;

    insert into public.assignment_history (
      organization_id, lead_id, assignment_id, event_type,
      to_agent_profile_id, reason, actor_type
    ) values (
      new.organization_id, new.lead_id, assignment_id, 'assigned',
      agent.id, 'Approved website consultation', 'workflow'
    );
  end if;
  return new;
end;
$$;

revoke all on function public.route_approved_consultation_callback()
  from public, anon, authenticated;

create trigger route_approved_consultation_callback
  after insert or update of decision on public.lead_manual_validation_reviews
  for each row when (new.decision = 'approved')
  execute function public.route_approved_consultation_callback();
