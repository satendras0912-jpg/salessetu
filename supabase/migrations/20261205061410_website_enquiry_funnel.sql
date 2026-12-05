-- Counts visible leads in the same rolling 90-day cohort as the attribution dashboard.
create function public.get_website_enquiry_funnel(requested_organization_id uuid)
returns table (
  landing_path text, source_label text, medium_label text, other_rows boolean,
  enquiries bigint, requested bigint, confirmed bigint, completed bigint
)
language sql stable security invoker set search_path = ''
as $$
  with cohort as (
    select l.id, l.organization_id, l.metadata ->> 'capture_intake_id' as intake_id,
      coalesce(nullif(rtrim(substring(l.landing_page_url from '^https://(?:www[.])?kavyarpitrealty[.]com(/[^?#]*)'), '/'), ''),
        case when l.landing_page_url ~ '^https://(?:www[.])?kavyarpitrealty[.]com/?([?#]|$)' then '/' else 'Unknown' end) as page,
      coalesce(nullif(btrim(l.utm_source), ''), 'Unknown') as source,
      coalesce(nullif(btrim(l.utm_medium), ''), 'Unknown') as medium,
      l.metadata ->> 'request_kind' = 'website_site_visit' as timed
    from public.leads l
    where l.organization_id = requested_organization_id and l.deleted_at is null
      and l.created_at >= now() - interval '90 days' and l.created_at <= now()
      and l.metadata ->> 'capture_route_key' = 'kavyarpit-web'
      and l.custom_fields ->> 'source' = 'kavyarpit_buyer_consultation'
      and public.has_organization_permission(requested_organization_id, 'dashboard.view')
      and public.has_organization_permission(requested_organization_id, 'leads.view')
      and public.has_organization_permission(requested_organization_id, 'site_visits.view')
  ), grouped as (
    select c.page, c.source, c.medium, count(*) as n,
      count(*) filter (where c.timed) as nr,
      count(*) filter (where v.confirmation_status='confirmed') as nc,
      count(*) filter (where v.status='completed') as nd
    from cohort c
    left join public.site_visits v on c.timed and v.organization_id=c.organization_id and v.lead_id=c.id
      and v.deleted_at is null and v.metadata ? 'website_request_intake_id'
      and v.metadata ->> 'website_request_intake_id'=c.intake_id
    group by c.page,c.source,c.medium
  ), ranked as (
    select *, row_number() over (order by n desc,page,source,medium) > 20 as remainder from grouped
  )
  select case when remainder then 'Other combinations' else page end,
    case when remainder then '' else source end, case when remainder then '' else medium end,
    remainder, sum(n)::bigint, sum(nr)::bigint, sum(nc)::bigint, sum(nd)::bigint
  from ranked group by 1,2,3,4 order by 4,5 desc,1,2,3;
$$;

revoke all on function public.get_website_enquiry_funnel(uuid) from public, anon;
grant execute on function public.get_website_enquiry_funnel(uuid) to authenticated;
