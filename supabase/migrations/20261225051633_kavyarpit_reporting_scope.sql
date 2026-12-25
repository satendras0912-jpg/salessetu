-- Reviewed Kavyarpit QA is independent of lead lifecycle. Existing privileges,
-- organization checks, search paths and other tenants' reporting rules are retained.
-- The one-off reviewed data labels are applied separately, never from user-entered text.
create or replace function public.get_lead_attribution_dashboard(requested_organization_id uuid, requested_days integer default 90)
returns table (dimension text, label text, lead_count bigint, qualified_count bigint, follow_up_count bigint, site_visit_count bigint, deal_count bigint, won_count bigint)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if requested_organization_id is null then raise exception 'An active organization is required'; end if;
  if requested_days < 1 or requested_days > 365 then raise exception 'Attribution period must be between 1 and 365 days'; end if;
  if auth.role() <> 'service_role' and (
    not public.has_organization_permission(requested_organization_id, 'dashboard.view') or
    not public.has_organization_permission(requested_organization_id, 'leads.view') or
    not public.has_organization_permission(requested_organization_id, 'followups.view') or
    not public.has_organization_permission(requested_organization_id, 'site_visits.view') or
    not public.has_organization_permission(requested_organization_id, 'deals.view')
  ) then raise exception 'Permission denied'; end if;
  return query
  with cohort as (
    select lead.id,
      case when requested_organization_id = '89bbcdc7-b930-41d4-b4e8-790f425f8e9c'::uuid
        then coalesce(nullif(btrim(regexp_replace(lead.utm_source, '[[:space:]]+', ' ', 'g')), ''),
                 nullif(btrim(regexp_replace(lead_source.name, '[[:space:]]+', ' ', 'g')), ''),
                 case when lead.metadata ->> 'capture_route_key' = 'kavyarpit-web'
                      then 'Website · channel unknown' else 'Unattributed' end)
        else coalesce(nullif(regexp_replace(lead_source.name, '[[:space:]]+', ' ', 'g'), ''), nullif(regexp_replace(lead.utm_source, '[[:space:]]+', ' ', 'g'), ''), 'Unattributed') end as source_label,
      coalesce(nullif(regexp_replace(lead.utm_campaign, '[[:space:]]+', ' ', 'g'), ''), nullif(regexp_replace(lead.campaign_name, '[[:space:]]+', ' ', 'g'), ''), 'Unattributed campaign') as campaign_label,
      case lead.geo_tag when 'noida' then 'Noida' when 'greater_noida' then 'Greater Noida' when 'greater_noida_west' then 'Greater Noida West' when 'siddharth_vihar' then 'Siddharth Vihar' when 'wave_city' then 'Wave City' when 'raj_nagar_extension' then 'Raj Nagar Extension' when 'ghaziabad' then 'Ghaziabad' else 'GEO mapping required' end as geo_label,
      lead.ai_qualified or lower(coalesce(lead.qualification_status, '')) in ('qualified', 'approved') as is_qualified,
      exists (select 1 from public.follow_up_tasks task where task.organization_id = requested_organization_id and task.lead_id = lead.id and task.deleted_at is null) as reached_follow_up,
      exists (select 1 from public.site_visits visit where visit.organization_id = requested_organization_id and visit.lead_id = lead.id and visit.deleted_at is null and (not (requested_organization_id = '89bbcdc7-b930-41d4-b4e8-790f425f8e9c'::uuid) or visit.status not in ('cancelled','no_show'))) as reached_site_visit,
      exists (select 1 from public.deals deal where deal.organization_id = requested_organization_id and deal.lead_id = lead.id and deal.deleted_at is null and (not (requested_organization_id = '89bbcdc7-b930-41d4-b4e8-790f425f8e9c'::uuid) or deal.status not in ('lost','cancelled'))) as reached_deal,
      exists (select 1 from public.deals deal where deal.organization_id = requested_organization_id and deal.lead_id = lead.id and deal.deleted_at is null and deal.status = 'won') as reached_won
    from public.leads lead left join public.lead_sources lead_source on lead_source.id = lead.lead_source_id and lead_source.organization_id = requested_organization_id
    where lead.organization_id = requested_organization_id and lead.deleted_at is null
      and (not (requested_organization_id = '89bbcdc7-b930-41d4-b4e8-790f425f8e9c'::uuid)
           or (lead.metadata ->> 'kr_report_group' is distinct from 'test'
               and lead.lead_status is distinct from 'archived'))
      and lead.created_at >= now() - make_interval(days => requested_days)
  ), grouped as (
    select 'source'::text as group_dimension, source_label as group_label, * from cohort
    union all select 'campaign'::text, campaign_label, * from cohort
    union all select 'geo'::text, geo_label, * from cohort
  )
  select group_dimension as dimension, group_label as label, count(*)::bigint as lead_count, count(*) filter (where is_qualified)::bigint as qualified_count, count(*) filter (where reached_follow_up)::bigint as follow_up_count, count(*) filter (where reached_site_visit)::bigint as site_visit_count, count(*) filter (where reached_deal)::bigint as deal_count, count(*) filter (where reached_won)::bigint as won_count
  from grouped group by group_dimension, group_label order by group_dimension, lead_count desc, group_label asc;
end;
$function$;

-- Counts visible leads in the same rolling 90-day cohort as the attribution dashboard.
create or replace function public.get_website_enquiry_funnel(requested_organization_id uuid)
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
      case when requested_organization_id = '89bbcdc7-b930-41d4-b4e8-790f425f8e9c'::uuid
        then coalesce(nullif(btrim(regexp_replace(l.utm_source, '[[:space:]]+', ' ', 'g')), ''),
                 nullif(btrim(regexp_replace((select s.name from public.lead_sources s where s.organization_id = l.organization_id and s.id = l.lead_source_id), '[[:space:]]+', ' ', 'g')), ''),
                 case when l.metadata ->> 'capture_route_key' = 'kavyarpit-web'
                      then 'Website · channel unknown' else 'Unattributed' end)
        else coalesce(nullif(btrim(l.utm_source), ''), 'Unknown') end as source,
      coalesce(nullif(btrim(l.utm_medium), ''), 'Unknown') as medium,
      l.metadata ->> 'request_kind' = 'website_site_visit' as timed
    from public.leads l
    where l.organization_id = requested_organization_id and l.deleted_at is null
      and (not (requested_organization_id = '89bbcdc7-b930-41d4-b4e8-790f425f8e9c'::uuid)
           or (l.metadata ->> 'kr_report_group' is distinct from 'test'
               and l.lead_status is distinct from 'archived'))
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

-- Include the canonical Wave City and Siddharth Vihar area guides in the existing booking cohort.
create or replace function public.get_guide_site_visit_funnel(requested_organization_id uuid)
returns table (guide_path text, requested bigint, confirmed bigint, completed bigint)
language sql stable security invoker set search_path = ''
as $$
  with bookings as (
    select l.id, l.organization_id, l.metadata ->> 'capture_intake_id' as intake_id,
      case when l.metadata ->> 'buyer_guide_path' ~ '^/blog/[a-z0-9][a-z0-9-]{0,127}$'
        or l.metadata ->> 'buyer_guide_path' in ('/locations/siddharth-vihar', '/locations/wave-city')
        then l.metadata ->> 'buyer_guide_path' end as guide
    from public.leads l
    where l.organization_id = requested_organization_id and l.deleted_at is null
      and (not (requested_organization_id = '89bbcdc7-b930-41d4-b4e8-790f425f8e9c'::uuid)
           or (l.metadata ->> 'kr_report_group' is distinct from 'test'
               and l.lead_status is distinct from 'archived'))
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
