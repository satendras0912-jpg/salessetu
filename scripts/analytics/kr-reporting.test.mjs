import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
const kr = "89bbcdc7-b930-41d4-b4e8-790f425f8e9c";
const other = "00000000-0000-4000-8000-000000000002";

test("reviewed fixtures are isolated across all three reports, preserving the existing grants and unaffected tenants", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create function auth.role() returns text language sql as 'select ''authenticated''::text';
      create function public.has_organization_permission(uuid,text) returns boolean language sql as
        'select $1 = current_setting(''test.org'')::uuid';
      create table leads(id int,organization_id uuid,created_at timestamptz default now(),deleted_at timestamptz,
        landing_page_url text,utm_source text,utm_medium text,metadata jsonb,custom_fields jsonb,lead_status text default 'new',
        lead_source_id int,utm_campaign text,campaign_name text,geo_tag text,ai_qualified boolean,qualification_status text);
      create table lead_sources(id int,organization_id uuid,name text);
      create table follow_up_tasks(organization_id uuid,lead_id int,deleted_at timestamptz);
      create table site_visits(organization_id uuid,lead_id int,deleted_at timestamptz,status text,confirmation_status text,metadata jsonb);
      create table deals(organization_id uuid,lead_id int,deleted_at timestamptz,status text);
      grant select on leads,site_visits,lead_sources to authenticated;
    `);
    for (const f of ["20261029160000_lead_attribution_dashboard","20261205061410_website_enquiry_funnel",
      "20261206132947_guide_site_visit_funnel", "20261211040000_wave_city_area_guide_attribution","20261225051633_kavyarpit_reporting_scope"]) {
      await db.exec(await readFile(new URL("../../supabase/migrations/"+f+".sql",import.meta.url),"utf8"));
    }
    for(const org of [kr, other]) {
      await db.query("insert into lead_sources values(1,$1,'Referral')",[org]);
      for(const [id,source,flag,status,sourceId] of [[1," Google  Ads ",null,"new",1],[2,null,"test","new",null],
          [3,null,null,"archived",null],[4,null,null,"new",null],[5,null,null,"new",1]]) {
        await db.query(`insert into leads(id,organization_id,utm_source,metadata,custom_fields,lead_status,lead_source_id,campaign_name)
          values ($1,$2,$3,$4,$5,$6,$7,'calisto_live_test')`,
          [id,org,source,{capture_route_key:"kavyarpit-web",capture_intake_id:String(id),request_kind:"website_site_visit",
          kr_report_group:flag},{source:"kavyarpit_buyer_consultation"},status,sourceId]);
      }
    }
    await db.exec(`insert into leads(id,organization_id,metadata) values (7,'${kr}',null);
      insert into leads(id,organization_id,deleted_at) values (8,'${kr}',now());
      insert into deals values('${kr}',2,null,'won');
      insert into site_visits values('${kr}',4,null,'cancelled','pending','{}');
      set role authenticated;`);
    const read = async (fn,org) => (await db.query("select * from "+fn+"($1)",[org])).rows;
    const main="get_lead_attribution_dashboard", web="get_website_enquiry_funnel", guide="get_guide_site_visit_funnel";
    await db.query("select set_config('test.org',$1,false)",[kr]);
    const rows=(await read(main,kr)).filter(r=>r.dimension==="source");
    assert.deepEqual(rows.map(r=>r.label).sort(),["Google Ads","Referral","Unattributed","Website · channel unknown"]);
    assert.ok(rows.every(r=> +r.won_count===0 && +r.site_visit_count===0 && +r.lead_count===1));
    assert.deepEqual((await read(web,kr)).map(r=>r.source_label).sort(),["Google Ads","Referral","Website · channel unknown"]);
    assert.equal(+(await read(guide,kr))[0].requested,3);
    await assert.rejects(read(main,other),/Permission denied/);
    assert.deepEqual(await read(web,other),[]);
    await db.query("select set_config('test.org',$1,false)",[other]);
    const prior=(await read(main,other)).filter(r=>r.dimension==="source");
    assert.equal(prior.reduce((n,r)=>n+Number(r.lead_count),0),5);
    assert.equal(+(await read(guide,other))[0].requested,5);
    await db.exec("reset role; set role anon");
    for(const fn of [main,web,guide]) await assert.rejects(read(fn,kr),/permission denied/);
  } finally { await db.close(); }
});
