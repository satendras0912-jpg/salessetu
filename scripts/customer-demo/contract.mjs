export const DEMO_ORG = 'd410c001-0000-4000-8000-000000000001';
export const DEMO_ROLE = 'd410c001-0000-4000-8000-000000000002';
export const DEMO_SLUG = 'salessetu-customer-demo';
export const DEMO_EMAIL = 'customer-demo@demo.salessetu.invalid';
export const DEMO_ROLE_CODE = 'customer_demo';
export const BLOCKED_REFS = ['haiaykipudthcbjyyjwd', 'fwlbtgdtixwqyquawrdb'];
export const DEMO_PERMISSIONS = [
  'dashboard.view', 'leads.view', 'lead_activities.view', 'lead_status_history.view',
  'leads.create', 'leads.update', 'leads.qualify',
  'assignment.view', 'assignment.view_all', 'assignment.manual_assign', 'assignment.reassign',
  'followups.view', 'followups.create', 'followups.update', 'followups.assign', 'followups.complete',
  'site_visits.view', 'site_visits.view_all', 'site_visits.create', 'site_visits.update',
  'site_visits.assign', 'site_visits.check_in', 'site_visits.complete',
  'inventory.view', 'inventory.match_review', 'lead_validation.view',
  'deals.view', 'deals.view_all', 'deals.create', 'deals.update', 'deals.manage_offers',
];
export const fixtureId = n => `d410c001-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const sqlLiteral = value => `'${String(value).replaceAll("'", "''")}'`;

/** These existing app guards have no catalogue seed in the historic migrations.
 * Only the isolated private operator installs their read-only definitions;
 * this grants no role and never changes a production migration or guard. */
export function stagingApplicationPermissionsSQL(expectedDatabaseName) {
  const definitions = [
    ['dashboard','view','dashboard.view','Enter the private demo dashboard'],
    ['lead_activities','view','lead_activities.view','Read the demo lead activity timeline'],
    ['lead_status_history','view','lead_status_history.view','Read the demo lead status timeline'],
  ];
  return `do $boundary$ begin if current_database() <> ${sqlLiteral(expectedDatabaseName)} then raise exception 'Staging database identity mismatch'; end if; end $boundary$;
    insert into public.permissions(module,action,code,description) values
    ${definitions.map(row=>'('+row.map(sqlLiteral).join(',')+')').join(',\n')}
    on conflict(code) do nothing;`;
}

export function assertStagingInput(input) {
  if (input.environment !== 'staging') throw new Error('Only an explicitly identified staging environment is allowed.');
  const api = new URL(input.supabaseUrl);
  const database = new URL(input.databaseUrl);
  const local = ['localhost','127.0.0.1','[::1]'].includes(api.hostname);
  const sameTarget = api.origin === input.expectedSupabaseOrigin;
  if (!sameTarget || api.username || api.password || api.search || api.hash || !['','/'].includes(api.pathname) ||
      (local ? !['http:','https:'].includes(api.protocol) : api.protocol !== 'https:') ||
      BLOCKED_REFS.some(ref => [api.hostname,database.hostname].some(host=>host.includes(ref)))) {
    throw new Error('The supplied Supabase target is not an approved isolated staging target.');
  }
  if (!['postgres:','postgresql:'].includes(database.protocol) || database.searchParams.get('options')) throw new Error('A plain PostgreSQL staging connection is required.');
  const databaseName = decodeURIComponent(database.pathname.slice(1));
  const loopbackDb = ['localhost','127.0.0.1','[::1]'].includes(database.hostname);
  if (!databaseName || input.expectedDatabaseName !== databaseName ||
      (!/(?:staging|demo|local|test)/i.test(databaseName) && !(loopbackDb && database.port === '55322'))) {
    throw new Error('The database must be a named staging/demo database or the isolated local Supabase port 55322.');
  }
  if (input.password && input.password.length < 20) throw new Error('Use a unique demo password of at least 20 characters.');
  if (!input.serviceKey || !input.publishableKey) throw new Error('Staging Auth admin and publishable keys are required.');
  return {api, database, databaseName};
}

export function schemaPreflightSQL(expectedDatabaseName) {
  const tables=['organizations','profiles','organization_members','roles','permissions','role_permissions','member_roles','leads','lead_sources','assignment_agent_profiles','follow_up_tasks','site_visits','builders','projects','inventory_units','deals','lead_manual_validation_reviews'];
  return `do $preflight$ declare missing text; begin
    if current_database() <> ${sqlLiteral(expectedDatabaseName)} then raise exception 'Staging database identity mismatch'; end if;
    select name into missing from unnest(array[${tables.map(sqlLiteral).join(',')}]) name where to_regclass('public.'||name) is null limit 1;
    if missing is not null then raise exception 'Required staging table is missing: %',missing; end if;
    select required.code into missing from unnest(array[${DEMO_PERMISSIONS.map(sqlLiteral).join(',')}]) as required(code) where not exists(select 1 from public.permissions p where p.code=required.code) limit 1;
    if missing is not null then raise exception 'Required staging permission is missing: %',missing; end if;
    if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in (${tables.filter(x=>!['roles','permissions','role_permissions'].includes(x)).map(sqlLiteral).join(',')}) and not c.relrowsecurity) then raise exception 'Required staging tables must have RLS enabled'; end if;
  end $preflight$;`;
}

const buyers = [
  ['Arjun Mehta','new','hot','Wave City',16500000,92,'google_ads'],
  ['Pooja Bansal','connected','warm','Siddharth Vihar',21000000,71,'meta_ads'],
  ['Vikram Sethi','qualified','hot','Siddharth Vihar',22000000,91,'website'],
  ['Rohan Kapoor','negotiation','hot','Wave City',16500000,95,'referral'],
  ['Sneha Gupta','site_visit_planned','hot','Siddharth Vihar',19500000,90,'google_ads'],
  ['Amit Jain','site_visit_completed','hot','Wave City',17000000,94,'referral'],
  ['Kavita Arora','nurturing','cold','Wave City',12000000,43,'meta_ads'],
  ['Ankit Malhotra','new','warm','Wave City',29000000,62,'website'],
  ['Isha Verma','qualified','hot','Wave City',17500000,84,'google_ads'],
  ['Sanjay Rao','site_visit_planned','warm','Siddharth Vihar',21000000,77,'website'],
];

/** Synthetic records only. Re-running never resets existing demo decisions. */
export function buildDemoSeedSQL(userId, expectedDatabaseName) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(userId)) throw new Error('A valid staging Auth user ID is required.');
  const q=sqlLiteral, org=q(DEMO_ORG), user=q(userId), marker=q(JSON.stringify({customer_demo:true,dataset_version:1}));
  const sql=[`begin;`,schemaPreflightSQL(expectedDatabaseName),`select pg_advisory_xact_lock(hashtext('salessetu-customer-demo-v1'));`,
    `do $guard$ begin
      if not exists(select 1 from auth.users where id=${user}::uuid and email=${q(DEMO_EMAIL)} and raw_app_meta_data->>'customer_demo'='true' and raw_app_meta_data->>'customer_demo_workspace_id'=${org}) then raise exception 'Auth user is not the marked synthetic demo account in this database'; end if;
      if exists(select 1 from public.organizations where (id=${org}::uuid or slug=${q(DEMO_SLUG)}) and (id<>${org}::uuid or slug<>${q(DEMO_SLUG)} or metadata->>'customer_demo' is distinct from 'true')) then raise exception 'Demo organization identifier collision'; end if;
      if exists(select 1 from public.organization_members where user_id=${user}::uuid and (organization_id<>${org}::uuid or is_owner)) then raise exception 'Demo login must have no other tenant membership or ownership'; end if;
      if exists(select 1 from public.roles where (id=${q(DEMO_ROLE)}::uuid or code=${q(DEMO_ROLE_CODE)}) and (id<>${q(DEMO_ROLE)}::uuid or code<>${q(DEMO_ROLE_CODE)} or is_system)) then raise exception 'Demo role identifier collision'; end if;
      if exists(select 1 from public.member_roles mr join public.organization_members om on om.id=mr.organization_member_id where mr.role_id=${q(DEMO_ROLE)}::uuid and om.organization_id<>${org}::uuid) then raise exception 'Demo role must not be used in another tenant'; end if;
      if exists(select 1 from public.member_roles mr join public.organization_members om on om.id=mr.organization_member_id where om.user_id=${user}::uuid and mr.role_id<>${q(DEMO_ROLE)}::uuid) then raise exception 'Demo login has unexpected elevated roles'; end if;
      if exists(select 1 from public.role_permissions rp join public.permissions p on p.id=rp.permission_id where rp.role_id=${q(DEMO_ROLE)}::uuid and p.code<>all(array[${DEMO_PERMISSIONS.map(q).join(',')}])) then raise exception 'Demo role contains a non-allowlisted permission'; end if;
    end $guard$;`,
    `select set_config('request.jwt.claims',${q(JSON.stringify({sub:userId,role:'service_role'}))},true);`,
    `insert into public.organizations(id,name,slug,organization_type,status,email,settings,metadata,created_by) values(${org},'SalesSetu Customer Demo',${q(DEMO_SLUG)},'brokerage','active',${q(DEMO_EMAIL)},'{"timezone":"Asia/Kolkata","locale":"en-IN","customer_demo":true,"live_outreach_enabled":false}',${marker},${user}) on conflict(id) do nothing;`,
    `insert into public.roles(id,code,name,description,is_system) values(${q(DEMO_ROLE)},${q(DEMO_ROLE_CODE)},'Customer Demo','Restricted synthetic demo operations; no owner/admin, export, live outreach or money operations.',false) on conflict(id) do nothing;`,
    `insert into public.role_permissions(role_id,permission_id) select ${q(DEMO_ROLE)}::uuid,id from public.permissions where code=any(array[${DEMO_PERMISSIONS.map(q).join(',')}]) on conflict(role_id,permission_id) do nothing;`,
    `insert into public.profiles(id,display_name,status,metadata) values(${user},'Demo Sales Advisor','active',${marker}) on conflict(id) do nothing;`,
    `insert into public.organization_members(id,organization_id,user_id,membership_status,is_owner,joined_at,metadata) values(${q(fixtureId(3))},${org},${user},'active',false,now(),${marker}) on conflict(organization_id,user_id) do nothing;`,
    `insert into public.member_roles(organization_member_id,role_id) select id,${q(DEMO_ROLE)}::uuid from public.organization_members where user_id=${user}::uuid and organization_id=${org}::uuid on conflict(organization_member_id,role_id) do nothing;`,
    `insert into public.assignment_agent_profiles(id,organization_id,user_id,agent_code,display_name,maximum_open_leads,auto_assignment_enabled,locations,metadata) values(${q(fixtureId(4))},${org},${user},'DEMO-001','Demo Sales Advisor',30,false,array['Wave City','Siddharth Vihar'],${marker}) on conflict(id) do nothing;`,
    `insert into public.builders(id,organization_id,builder_code,legal_name,brand_name,metadata,created_by) values(${q(fixtureId(10))},${org},'DEMO-ASTER','Demo Aster Developers','Demo Aster',${marker},${user}) on conflict(id) do nothing;`,
  ];
  for (const [i,name,location,price] of [[11,'Demo Aster Heights','Wave City',15500000],[12,'Demo Aster Gardens','Siddharth Vihar',20500000]]) {
    sql.push(`insert into public.projects(id,organization_id,builder_id,project_code,project_name,project_type,status,city,locality,minimum_price,maximum_price,metadata,created_by) values(${q(fixtureId(i))},${org},${q(fixtureId(10))},${q('DEMO-P'+i)},${q(name)},'residential','active','Ghaziabad',${q(location)},${price},${price+3000000},${marker},${user}) on conflict(id) do nothing;`);
    sql.push(`insert into public.inventory_units(id,organization_id,project_id,inventory_code,unit_number,property_type,bedrooms,super_area,current_price,minimum_negotiable_price,metadata,created_by) values(${q(fixtureId(i+10))},${org},${q(fixtureId(i))},${q('DEMO-U'+i)},'T1-1403','apartment',3,2100,${price},${price-500000},${marker},${user}) on conflict(id) do nothing;`);
  }
  const sources=['google_ads','meta_ads','website','referral'];
  for(const [i,source] of sources.entries()) sql.push(`insert into public.lead_sources(id,organization_id,name,code,source_type,metadata) values(${q(fixtureId(30+i))},${org},${q('Demo '+source.replaceAll('_',' '))},${q('demo-'+source)},${q(source)},${marker}) on conflict(id) do nothing;`);
  for(const [i,[name,status,temp,location,budget,score,source]] of buyers.entries()) {
    const assigned=i!==0&&i!==7;
    sql.push(`insert into public.leads(id,organization_id,lead_source_id,full_name,email,lead_status,lead_temperature,preferred_location,preferred_city,property_type,unit_type,bedrooms,budget_min,budget_max,qualification_status,qualification_score,qualification_summary,assigned_to,assignment_status,assigned_at,consent_status,do_not_call,do_not_email,do_not_whatsapp,notes,tags,metadata,created_by) values(${q(fixtureId(100+i))},${org},${q(fixtureId(30+sources.indexOf(source)))},${q('Demo '+name)},${q(name.toLowerCase().replaceAll(' ','.')+'@demo.salessetu.invalid')},${q(status)},${q(temp)},${q(location)},'Ghaziabad','apartment','3 BHK',3,${budget-1500000},${budget},${q(['new','connected','nurturing'].includes(status)?'pending':'qualified')},${score},'Fictional demonstration requirements; no actual customer contact.',${assigned?user:'null'},${q(assigned?'assigned':'unassigned')},${assigned?'now()':'null'},'withdrawn',true,true,true,'Synthetic demo buyer. No real outreach.',array['customer-demo'],${marker},${user}) on conflict(id) do nothing;`);
    if(!['new','connected','nurturing'].includes(status)) sql.push(`insert into public.lead_manual_validation_reviews(organization_id,lead_id,decision,reason,notes,reviewed_by) values(${org},${q(fixtureId(100+i))},'approved','Synthetic staging fixture approved for demonstration only.','No actual buyer validation or communication.',${user}) on conflict(organization_id,lead_id) do nothing;`);
  }
  for(const [i,leadIndex,hours,title] of [[200,2,-1,'Review qualified demo enquiry'],[201,8,2,'Discuss sample floor plan'],[202,4,3,'Prepare for the family visit'],[203,9,24,'Review buyer financing requirement']]) sql.push(`insert into public.follow_up_tasks(id,organization_id,lead_id,title,description,follow_up_type,due_at,assigned_to,assigned_by,metadata,created_by) values(${q(fixtureId(i))},${org},${q(fixtureId(100+leadIndex))},${q(title)},'Internal demo task; no external message or call.','general',now()+interval '${hours} hours',${user},${user},${marker},${user}) on conflict(id) do nothing;`);
  for(const [i,leadIndex,completed,projectId] of [[300,4,false,12],[301,9,false,12],[302,3,true,11],[303,5,true,11]]) sql.push(`insert into public.site_visits(id,organization_id,lead_id,title,project_name,project_reference_id,status,scheduled_start_at,scheduled_end_at,assigned_agent_id,outcome,outcome_summary,visit_completed_at,metadata,created_by) values(${q(fixtureId(i))},${org},${q(fixtureId(100+leadIndex))},'Demo family site visit',${q(projectId===11?'Demo Aster Heights':'Demo Aster Gardens')},${q(fixtureId(projectId))},${q(completed?'completed':'scheduled')},now()+interval '${completed?-24:4+(i-300)*3} hours',now()+interval '${completed?-23:5+(i-300)*3} hours',${user},${completed?"'interested'":'null'},${completed?"'Synthetic buyer liked the sample layout; review an offer.'":'null'},${completed?"now()-interval '23 hours'":'null'},${marker},${user}) on conflict(id) do nothing;`);
  for(const [i,leadIndex,visitId,status,value] of [[400,3,302,'negotiation',15300000],[401,5,303,'open',15600000]]) sql.push(`insert into public.deals(id,organization_id,lead_id,site_visit_id,inventory_unit_id,status,assigned_to,listed_price_snapshot,quoted_price_snapshot,booking_probability,notes,created_by) values(${q(fixtureId(i))},${org},${q(fixtureId(100+leadIndex))},${q(fixtureId(visitId))},${q(fixtureId(21))},${q(status)},${user},15500000,${value},70,'Synthetic deal: presenter approval is required for commercial and booking steps.',${user}) on conflict(id) do nothing;`);
  sql.push(`commit;`);
  return sql.join('\n');
}
