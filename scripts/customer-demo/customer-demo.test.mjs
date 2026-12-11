import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { PGlite } from '@electric-sql/pglite';
import { assertStagingInput, buildDemoSeedSQL, stagingApplicationPermissionsSQL, DEMO_ORG, DEMO_EMAIL, DEMO_PERMISSIONS, fixtureId } from './contract.mjs';
import { provisionCustomerDemo } from './provision.mjs';

const userId='d410c001-0000-4000-8000-000000000999';
const input={environment:'staging',supabaseUrl:'http://127.0.0.1:55321',expectedSupabaseOrigin:'http://127.0.0.1:55321',databaseUrl:'postgresql://postgres:synthetic@127.0.0.1:55322/postgres',expectedDatabaseName:'postgres',password:'synthetic-demo-password-12345',serviceKey:'synthetic-admin-key',publishableKey:'synthetic-publishable-key'};
function runtime() {
  const exports={};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../../lib/demo/customer-demo.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,process:{env:{}},URL,Date});
  return exports;
}
test('runtime fails closed for production, inherited preview config and wrong trusted metadata',()=>{
  const r=runtime(),env={SALESSETU_CUSTOMER_DEMO_MODE:'1',NEXT_PUBLIC_SUPABASE_URL:input.supabaseUrl,SALESSETU_DEMO_EXPECTED_SUPABASE_URL:input.expectedSupabaseOrigin};
  assert.equal(r.getCustomerDemoConfiguration({}),null);
  assert.throws(()=>r.getCustomerDemoConfiguration({VERCEL_GIT_COMMIT_REF:'feature/customer-demo-workspace'}),/pending/);
  assert.throws(()=>r.getCustomerDemoConfiguration({...env,VERCEL_ENV:'production'}),/restricted/);
  for(const ref of ['haiaykipudthcbjyyjwd','fwlbtgdtixwqyquawrdb'])assert.throws(()=>r.getCustomerDemoConfiguration({...env,NEXT_PUBLIC_SUPABASE_URL:`https://${ref}.supabase.co`,SALESSETU_DEMO_EXPECTED_SUPABASE_URL:`https://${ref}.supabase.co`}),/boundary/);
  const config=r.getCustomerDemoConfiguration(env);assert.equal(config.organizationId,DEMO_ORG);
  assert.equal(r.customerDemoUserAllowed(config,{customer_demo:true,customer_demo_workspace_id:DEMO_ORG}),true);
  for(const metadata of [{},{customer_demo:'true',customer_demo_workspace_id:DEMO_ORG},{customer_demo:true,customer_demo_workspace_id:'another-org'}])assert.equal(r.customerDemoUserAllowed(config,metadata),false);
});
test('provisioning target rejects production databases, mismatched origins and ordinary postgres ports',()=>{
  assert.equal(assertStagingInput(input).databaseName,'postgres');
  for(const change of [{environment:'production'},{expectedSupabaseOrigin:'https://another.invalid'},{databaseUrl:'postgres://x:y@db.haiaykipudthcbjyyjwd.supabase.co/postgres'},{databaseUrl:'postgres://x:y@127.0.0.1:5432/postgres'},{password:'short'}])assert.throws(()=>assertStagingInput({...input,...change}));
});
test('database preflight failure prevents all Auth calls; unmarked users cannot be repurposed',async()=>{
  let calls=0;
  await assert.rejects(provisionCustomerDemo(input,{runSql:async()=>{throw Error('wrong database')},createClient:()=>{calls++;}}),/wrong database/);assert.equal(calls,0);
  await assert.rejects(provisionCustomerDemo(input,{runSql:async()=>'',createClient:()=>({auth:{admin:{listUsers:async()=>({data:{users:[{id:userId,email:DEMO_EMAIL,app_metadata:{}}]}})}}})}),/unmarked/);
});

const source=name=>readFileSync(new URL('../../supabase/migrations/'+name,import.meta.url),'utf8');
function table(sql,name){const m=sql.match(new RegExp('create table (?:if not exists )?public\\.'+name+' \\([\\s\\S]*?\\n\\);','i'));assert.ok(m,`DDL missing for ${name}`);return m[0];}
async function fixture(){
  const db=new PGlite();
  try {
  await db.exec(`create role authenticated;create role anon;create role service_role;create schema auth;
    create table auth.users(id uuid primary key,email text,raw_app_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;`);
  await db.exec(`create function auth.role() returns text language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role'$$;grant usage on schema auth to authenticated;`);
  await db.exec(source('001_initial_schema.sql'));
  await db.exec(source('002_rbac.sql'));
  await db.exec(source('003_leads.sql'));
  for(const name of ['lead_activities','follow_up_tasks'])await db.exec(table(source('004_followups.sql'),name));
  await db.exec(table(source('005_site_visits.sql'),'site_visits'));
  const inventory=source('008_inventory.sql');
  for(const name of ['builders','projects'])await db.exec(table(inventory,name));
  for(const name of ['project_phases','project_towers','project_floors','unit_configurations','bookings'])await db.exec(`create table public.${name}(id uuid primary key);`);
  await db.exec(table(inventory,'inventory_units'));
  await db.exec(table(source('012_assignment_engine.sql'),'assignment_agent_profiles'));
  await db.exec(table(source('20261101160000_manual_lead_validation_queue.sql'),'lead_manual_validation_reviews'));
  const manualGate=source('20261101210000_owner_manual_validation_overrides.sql');
  await db.exec(table(manualGate,'lead_manual_validation_overrides'));
  for(const name of ['assert_manual_validation_sales_access','enforce_manual_validation_follow_up_gate','enforce_manual_validation_site_visit_gate']) {
    const sql=manualGate.match(new RegExp('create or replace function public\\.'+name+'\\([\\s\\S]*?\\n\\$\\$;'));
    assert.ok(sql,`Manual validation function missing: ${name}`);await db.exec(sql[0]);
  }
  for(const name of ['follow_up_tasks_manual_validation_gate','site_visits_manual_validation_gate']) {
    const sql=manualGate.match(new RegExp('create trigger '+name+'[\\s\\S]*?;'));
    assert.ok(sql,`Manual validation trigger missing: ${name}`);await db.exec(sql[0]);
  }
  const deals=source('045_DealOS_Foundation.sql');await db.exec(deals.match(/create type public\.deal_status as enum \([\s\S]*?\);/)[0]);await db.exec(table(deals,'deals'));
  await db.exec(source('20261103230000_gated_deal_conversion.sql'));
  // Load the actual migration catalogue rather than inventing every permission
  // the demo expects. This caught the real full-replay dashboard catalogue gap.
  for(const name of readdirSync(new URL('../../supabase/migrations',import.meta.url)).filter(name=>name.endsWith('.sql')).sort()) {
    for(const statement of source(name).matchAll(/^insert\s+into\s+public\.permissions\s*\([\s\S]*?;/gim))await db.exec(statement[0]);
  }
  const missing=(await db.query('select code from unnest($1::text[]) as expected(code) where not exists(select 1 from public.permissions p where p.code=expected.code) order by code',[DEMO_PERMISSIONS])).rows.map(row=>row.code);
  assert.deepEqual(missing,['dashboard.view','lead_activities.view','lead_status_history.view']);
  const dbName=(await db.query('select current_database() as name')).rows[0].name;
  const grants=(await db.query('select count(*)::int n from role_permissions')).rows[0].n;
  await assert.rejects(db.exec(stagingApplicationPermissionsSQL('wrong_database')),/identity mismatch/);
  await db.exec(stagingApplicationPermissionsSQL(dbName));
  await db.exec(stagingApplicationPermissionsSQL(dbName));
  assert.equal((await db.query('select count(*)::int n from role_permissions')).rows[0].n,grants);
  const rows=await db.query("select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'");
  for(const r of rows.rows)await db.exec(`alter table public.${r.relname} enable row level security`);
  // Supabase supplies Data API table grants separately from repository RLS.
  // Grant only the fixture operations under test; the actual policies still
  // decide which tenant rows may be read or updated.
  await db.exec('grant select,update on public.leads to authenticated;grant select on public.organizations to authenticated;');
  await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)',[userId,DEMO_EMAIL,JSON.stringify({customer_demo:true,customer_demo_workspace_id:DEMO_ORG})]);
  return db;
  } catch(error) { await db.close(); throw error; }
}
test('synthetic seed uses repository constraints, is idempotent and preserves another tenant',async()=>{
  const db=await fixture();try{
    const dbName=(await db.query('select current_database() as name')).rows[0].name;
    await db.exec(buildDemoSeedSQL(userId,dbName));
    await db.exec(buildDemoSeedSQL(userId,dbName));
    assert.equal((await db.query('select count(*)::int as n from leads')).rows[0].n,10);
    assert.equal((await db.query('select count(*)::int as n from site_visits')).rows[0].n,4);
    assert.equal((await db.query('select count(*)::int as n from deals')).rows[0].n,2);
    await assert.rejects(db.query("insert into follow_up_tasks(organization_id,lead_id,title,follow_up_type,due_at,assigned_to,created_by) values($1,$2,'Unvalidated sample task','general',now(),$3,$3)",[DEMO_ORG,fixtureId(100),userId]),/blocked by manual validation/);
    assert.equal((await db.query('select is_owner from organization_members where user_id=$1',[userId])).rows[0].is_owner,false);
    assert.equal((await db.query('select count(*)::int as n from role_permissions where role_id=$1',[fixtureId(2)])).rows[0].n,DEMO_PERMISSIONS.length);
    assert.equal((await db.query('select count(*)::int as n from leads where phone is not null or not do_not_call or not do_not_email or not do_not_whatsapp')).rows[0].n,0);
    const other=fixtureId(888);
    await db.query("insert into organizations(id,name,slug,organization_type) values($1,'Other synthetic tenant','other-synthetic','brokerage')",[other]);
    await db.query("insert into leads(organization_id,full_name) values($1,'Other synthetic buyer')",[other]);
    await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:userId,role:'authenticated'})]);
    assert.equal((await db.query('select count(*)::int as n from leads')).rows[0].n,10);
    assert.equal((await db.query('select count(*)::int as n from organizations')).rows[0].n,1);
    await db.query("update leads set notes='Demo change' where id=$1",[fixtureId(100)]);
    await assert.rejects(db.query('update leads set organization_id=$1,lead_source_id=null where id=$2',[other,fixtureId(100)]),/row-level security/);
    await db.exec('reset role');
    await db.query('insert into organization_members(organization_id,user_id,is_owner) values($1,$2,false)',[other,userId]);
    await assert.rejects(db.exec(buildDemoSeedSQL(userId,dbName)),/no other tenant/);await db.exec('rollback');
    assert.equal((await db.query('select count(*)::int as n from leads where organization_id=$1',[other])).rows[0].n,1);
  }finally{await db.close();}
});
