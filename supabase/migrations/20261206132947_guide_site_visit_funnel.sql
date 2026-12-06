-- Count each timed website intake once, independently of its first landing page.
create function public.get_guide_site_visit_funnel(requested_organization_id uuid)
returns table (guide_path text, requested bigint, confirmed bigint, completed bigint)
language sql stable security invoker set search_path = ''
as $$
  with bookings as (
    select l.id, l.organization_id, l.metadata ->> 'capture_intake_id' as intake_id,
      case when l.metadata ->> 'buyer_guide_path' ~ '^/blog/[a-z0-9][a-z0-9-]{0,127}$'
        then l.metadata ->> 'buyer_guide_path' end as guide
    from public.leads l
    where l.organization_id = requested_organization_id and l.deleted_at is null
      and l.created_at between now() - interval '90 days' and now()
      and l.metadata ->> 'capture_route_key' = 'kavyarpit-web'
      and l.custom_fields ->> 'source' = 'kavyarpit_buyer_consultation'
      and l.metadata ->> 'request_kind' = 'website_site_visit'
      and nullif(l.metadata ->> 'capture_intake_id', '') is not null
      and public.has_organization_permission(requested_organization_id, 'dashboard.view')
      and public.has_organization_permission(requested_organization_id, 'leads.view')
      and public.has_organization_permission(requested_organization_id, 'site_visits.view')
  )
  select b.guide, count(distinct b.intake_id),
    count(distinct b.intake_id) filter (where v.confirmation_status = 'confirmed'),
    count(distinct b.intake_id) filter (where v.status = 'completed')
  from bookings b
  left join public.site_visits v on v.organization_id = b.organization_id and v.lead_id = b.id
    and v.deleted_at is null and v.metadata ? 'website_request_intake_id'
    and v.metadata ->> 'website_request_intake_id' = b.intake_id
  group by b.guide
  order by b.guide is null, count(distinct b.intake_id) desc, b.guide;
$$;

revoke all on function public.get_guide_site_visit_funnel(uuid) from public, anon;
grant execute on function public.get_guide_site_visit_funnel(uuid) to authenticated;
