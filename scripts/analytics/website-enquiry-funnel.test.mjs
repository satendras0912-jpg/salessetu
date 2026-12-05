import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = new URL("../../supabase/migrations/20261205061410_website_enquiry_funnel.sql", import.meta.url);

test("website funnel scopes the cohort, preserves unknowns and matches only the originating booking", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create function public.has_organization_permission(uuid,text) returns boolean language sql as
        'select $1 = current_setting(''test.organization'')::uuid';
      create table leads (id int, organization_id uuid, created_at timestamptz default now(), deleted_at timestamptz,
        landing_page_url text,utm_source text,utm_medium text,metadata jsonb,custom_fields jsonb);
      create table site_visits (lead_id int,organization_id uuid,deleted_at timestamptz,
        metadata jsonb,status text,confirmation_status text);
      grant select on leads,site_visits to authenticated;
    `);
    await db.exec(await readFile(migration, "utf8"));
    const org = "00000000-0000-4000-8000-000000000001";
    const other = "00000000-0000-4000-8000-000000000002";
    for (const [id, organization, page, timed] of [
      [1,org,"https://kavyarpitrealty.com/blog/?utm_source=private",true],
      [2,org,"https://www.kavyarpitrealty.com/blog",false],
      [3,org,null,false], [4,other,null,true],
    ]) {
      await db.query("insert into leads(id,organization_id,landing_page_url,utm_source,utm_medium,metadata,custom_fields) values ($1,$2,$3,'google','search_referral',$4,$5)",
        [id,organization,page,{capture_route_key:"kavyarpit-web",capture_intake_id:String(id),request_kind:timed?"website_site_visit":"consultation"},{source:"kavyarpit_buyer_consultation"}]);
    }
    for (const [lead, key, status, confirmation] of [[1,"1","completed","confirmed"],[2,"incorrect","completed","confirmed"],[3,"3","completed","confirmed"]]) {
      await db.query("insert into site_visits values ($1,$2,null,$3,$4,$5)",[lead,org,{website_request_intake_id:key},status,confirmation]);
    }
    await db.exec("set role authenticated");
    await db.query("select set_config('test.organization',$1,false)",[org]);
    const read = async id => (await db.query("select * from get_website_enquiry_funnel($1)",[id])).rows;
    const rows = await read(org);
    assert.equal(rows.length,2);
    assert.deepEqual([rows[0].landing_path,rows[0].source_label,rows[0].medium_label],["/blog","google","search_referral"]);
    assert.deepEqual(["enquiries","requested","confirmed","completed"].map(k=>Number(rows[0][k])),[2,1,1,1]);
    assert.equal(rows[1].landing_path,"Unknown");
    assert.equal(Number(rows[1].completed),0);
    assert.deepEqual(await read(other),[]);
    await db.exec("reset role; set role anon");
    await assert.rejects(read(org), /permission denied/);
  } finally {
    await db.close();
  }
});
