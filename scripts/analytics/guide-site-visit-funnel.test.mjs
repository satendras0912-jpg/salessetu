import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = new URL("../../supabase/migrations/20261206132947_guide_site_visit_funnel.sql", import.meta.url);
const org = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const english = "/blog/preparing-for-a-site-visit";
const hindi = english + "-hindi";

test("a guide receives credit for its own timed requests and their visible outcomes", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create function public.has_organization_permission(uuid, text) returns boolean language sql as
        'select $1 = current_setting(''test.org'')::uuid and $2 <> current_setting(''test.denied'')';
      create table leads (id int, organization_id uuid, created_at timestamptz, deleted_at timestamptz,
        landing_page_url text, metadata jsonb, custom_fields jsonb);
      create table site_visits (lead_id int, organization_id uuid, deleted_at timestamptz, metadata jsonb,
        status text, confirmation_status text, visible boolean);
      alter table leads enable row level security;
      alter table site_visits enable row level security;
      create policy visible_leads on leads for select to authenticated using (id <> 12);
      create policy visible_visits on site_visits for select to authenticated using (visible);
      grant select on leads, site_visits to authenticated;
    `);
    await db.exec(await readFile(migration, "utf8"));
    await db.exec(await readFile(new URL("../../supabase/migrations/20261211022852_siddharth_vihar_area_guide_attribution.sql", import.meta.url), "utf8"));
    await db.exec(await readFile(new URL("../../supabase/migrations/20261211040000_wave_city_area_guide_attribution.sql", import.meta.url), "utf8"));

    async function lead(id, guide, overrides = {}) {
      const metadata = { capture_route_key: "kavyarpit-web", request_kind: "website_site_visit",
        capture_intake_id: String(id), buyer_guide_path: guide, ...overrides };
      await db.query("insert into leads values ($1,$2,now(),null,$3,$4,$5)",
        [id, org, "https://kavyarpitrealty.com/", metadata, { source: "kavyarpit_buyer_consultation" }]);
    }
    await lead(1, hindi);
    await lead(2, english);
    await lead(3, hindi);
    await lead(4, null);
    await lead(5, hindi, { request_kind: "consultation" });
    await lead(6, hindi, { capture_route_key: "different-route" });
    await lead(7, hindi);
    await lead(8, hindi);
    await lead(9, hindi);
    await lead(10, "/blog/private?contact=omit");
    await lead(11, hindi, { capture_intake_id: "" });
    await lead(12, hindi);
    const area = "/locations/siddharth-vihar";
    const wave = "/locations/wave-city";
    await lead(16, wave);
    await lead(13, area);
    await lead(14, area + "/sg-nakshatra");
    await lead(15, area + "?contact=omit");
    await db.query("update leads set organization_id=$1 where id=7", [other]);
    await db.exec("update leads set created_at=now()-interval '91 days' where id=8; update leads set deleted_at=now() where id=9");
    // Historical visits can have a guide as the landing page but no booking-guide attribution.
    await db.query("update leads set landing_page_url=$1 where id=4", ["https://kavyarpitrealty.com" + english]);
    async function visit(id, intake, status, confirmation, visible = true, organization = org) {
      await db.query("insert into site_visits values ($1,$2,null,$3,$4,$5,$6)",
        [id, organization, { website_request_intake_id: intake }, status, confirmation, visible]);
    }
    await visit(1, "1", "completed", "confirmed");
    await visit(1, "1", "completed", "confirmed"); // A repeated matching row cannot inflate any count.
    await visit(2, "2", "scheduled", "confirmed");
    await visit(3, "different-intake", "completed", "confirmed");
    await visit(3, "3", "completed", "confirmed", false);
    await visit(3, "3", "completed", "confirmed", true, other);
    await visit(4, "4", "completed", "confirmed");
    await visit(16, "16", "draft", "pending");
    await visit(13, "13", "completed", "confirmed");
    await db.exec("update site_visits set deleted_at=now() where lead_id=4");
    await db.exec("set role authenticated");
    await db.query("select set_config('test.org',$1,false), set_config('test.denied','none',false)", [org]);

    const read = async organization => (await db.query("select * from get_guide_site_visit_funnel($1)", [organization])).rows;
    const metrics = rows => rows.map(r => [r.guide_path, Number(r.requested), Number(r.confirmed), Number(r.completed)]);
    assert.deepEqual(metrics(await read(org)), [[hindi, 2, 1, 1], [english, 1, 1, 0], [area, 1, 1, 1], [wave, 1, 0, 0], [null, 4, 0, 0]]);
    assert.deepEqual(await read(other), []);
    for (const permission of ["dashboard.view", "leads.view", "site_visits.view"]) {
      await db.query("select set_config('test.denied',$1,false)", [permission]);
      assert.deepEqual(await read(org), []);
    }
    await db.exec("reset role; set role anon");
    await assert.rejects(read(org), /permission denied/);
  } finally {
    await db.close();
  }
});
