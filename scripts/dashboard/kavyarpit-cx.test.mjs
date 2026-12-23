import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { renderToStaticMarkup as render } from "react-dom/server";
import * as jsx from "react/jsx-runtime";

const org = "kavyarpit-practice";
const prefix = "Kavyarpit Realty · ";
const source = (p) =>
  readFileSync(new URL("../../" + p, import.meta.url), "utf8");
const deps = {
  "server-only": {},
  "react/jsx-runtime": jsx,
  "next/link": {
    default: ({ href, children, className }) =>
      jsx.jsx("a", { href, children, className }),
  },
};
function load(path, extras = {}) {
  const exports = {};
  const code = ts.transpileModule(source(path), {
    fileName: path,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  Function(
    "exports",
    "require",
    code,
  )(exports, (k) => {
    const result = extras[k] ?? deps[k];
    assert.ok(result, "Unexpected dependency " + k);
    return result;
  });
  return exports;
}
function dbFixture(data) {
  const reads = [];
  function from(table) {
    const query = { table, conditions: [] };
    reads.push(query);
    let rows = data[table];
    const builder = {};
    for (const key of [
      "select",
      "order",
      "is",
      "eq",
      "gte",
      "lte",
      "gt",
      "not",
      "limit",
      "in",
      "range",
    ]) {
      builder[key] = (...args) => {
        query.conditions.push([key, ...args]);
        if (key === "gt") rows = rows.filter((r) => r[args[0]] > args[1]);
        if (key === "limit") query.size = args[0];
        if (key === "range") query.range = args;
        return builder;
      };
    }
    builder.then = (resolve) =>
      resolve({
        data: query.range
          ? rows.slice(query.range[0], query.range[1] + 1)
          : rows.slice(0, query.size ?? rows.length),
        count: rows.length,
        error: null,
      });
    return builder;
  }
  return { reads, client: { createClient: async () => ({ from }) } };
}
const lead = {
  id: "qa",
  organizationId: org,
  fullName: "Practice buyer",
  preferredLocation: "Noida",
  preferredProject: "Practice Towers",
  bedrooms: 3,
  budgetMin: 10000000,
  budgetMax: 15000000,
  budgetCurrency: "INR",
  createdAt: "2026-12-23T02:00:00Z",
  consentStatus: "granted",
  priority: "normal",
  validation: { decision: "approved" },
  assignmentStatus: "assigned",
  assignment: { agentName: "Advisor A" },
  leadStatus: "new",
  leadTemperature: "hot",
  aiQualification: { score: 87, recommendedAction: "send_details" },
};

test(
  prefix +
    "budget, currency, verification, stable top three and final matching unit after 500",
  async () => {
    const inventory_units = Array.from({ length: 501 }, (_, i) => ({
      id: String(i).padStart(4, "0"),
      currency: "INR",
      current_price: 11500000,
      metadata: { verification_date: "2026-12-01" },
      projects: {
        city: "Noida",
        locality: "Noida",
        project_name: i === 500 ? "Practice Towers" : "Sample",
      },
    }));
    for (const row of inventory_units.slice(0, 3))
      row.projects.project_name = lead.preferredProject;
    inventory_units[0].currency = "USD";
    inventory_units[1].current_price = 17500000;
    inventory_units[2].metadata = {};
    const { reads, client } = dbFixture({ inventory_units });
    const { getLeadInventoryMatchSuggestions: matches } = load(
      "lib/inventory/lead-inventory-match-service.ts",
      { "@/lib/supabase/server": client },
    );
    assert.deepEqual(await matches("", lead), []);
    assert.equal(reads.length, 0);
    const best = await matches(org, lead);
    assert.deepEqual(
      best.map((s) => s.inventoryUnitId),
      ["0500", "0003", "0004"],
    );
    assert.equal(reads.length, 3);
    for (const query of reads)
      for (const [column, value] of [
        ["organization_id", org],
        ["projects.organization_id", org],
        ["sales_status", "open"],
        ["unit_status", "available"],
      ])
        assert.ok(
          query.conditions.some(
            ([op, c, v]) => op === "eq" && c === column && v === value,
          ),
        );
  },
);
test(prefix + "cards respect preference over a hot score", () => {
  const Table = load("components/leads/LeadTable.tsx").default;
  const card = render(Table({ leads: [{ ...lead, doNotWhatsapp: true }] }));
  assert.match(card, /Details only/);
  assert.match(card, /No WhatsApp/);
  const blocked = render(
    Table({
      leads: [
        {
          ...lead,
          consentStatus: "withdrawn",
          aiQualification: {
            score: 75,
            recommendedAction: "close_or_suppress",
          },
        },
      ],
    }),
  );
  assert.match(blocked, /Hold contact/);
  assert.doesNotMatch(blocked, /tel:|wa\.me|mailto:/);
});
test(
  prefix +
    "Today combines IST tasks and visits, exact actions and owner-only unread count",
  async () => {
    let adminReads = 0;
    const now = "2026-12-23T02:00:00Z";
    const task = {
      lead_id: "qa",
      id: "task1",
      title: "Check requirements",
      due_at: "2026-12-23T05:30:00Z",
      leads: { full_name: lead.fullName },
    };
    const visit = {
      lead_id: "qa",
      id: "visit1",
      project_name: "Practice Towers",
      scheduled_start_at: "2026-12-23T04:00:00Z",
      confirmation_status: "pending",
      leads: task.leads,
    };
    const Desk = load("components/dashboard/TodayDesk.tsx", {
      "@/lib/supabase/admin": {
        createAdminClient: () => ({
          rpc: async (name, p) => {
            adminReads++;
            assert.equal(p.org, org);
            assert.equal(p.bucket, "unread");
            return { data: [{ total: 3 }] };
          },
        }),
      },
      "@/lib/follow-ups/worklist-contract": { parseWorklistFilters: (p) => p },
      "@/lib/site-visits/worklist-contract": {
        parseSiteVisitWorklistFilters: (p) => p,
      },
      "@/lib/follow-ups/worklist-service": {
        getFollowUpWorklist: async ({ view }) => ({
          now,
          total: view === "today" ? 1 : 0,
          tasks: view === "today" ? [task] : [],
        }),
      },
      "@/lib/site-visits/worklist-service": {
        getSiteVisitWorklist: async () => ({ now, total: 1, visits: [visit] }),
      },
    }).default;
    const args = { tasks: true, visits: true, owner: null };
    const html = render(await Desk(args));
    assert.match(html, /#follow-up-task-task1/);
    assert.match(html, /#site-visit-visit1/);
    assert.match(html, /9:30/);
    assert.ok(html.indexOf("visit1") < html.indexOf("task1"));
    assert.equal(adminReads, 0);
    assert.doesNotMatch(html, /Unread chats/);
    assert.match(
      render(await Desk({ ...args, owner: { org, actor: "owner" } })),
      /Unread chats/,
    );
    assert.equal(adminReads, 1);
  },
);
test(
  prefix + "journey respects restricted sections and financial visibility",
  async () => {
    const { client, reads } = dbFixture({
      deals: [
        {
          id: "deal1",
          created_at: lead.createdAt,
          status: "won",
          booking_id: "book1",
          won_at: lead.createdAt,
        },
      ],
      booking_payment_schedules: [
        { booking_id: "book1", sequence_number: 2, paid_at: lead.createdAt },
      ],
    });
    const Journey = load("components/leads/BuyerJourney.tsx", {
      "@/lib/supabase/server": client,
    }).default;
    const opts = {
      org,
      access: {},
      lead: { ...lead, followUps: [{ title: "Private" }] },
      deals: false,
      financial: false,
    };
    assert.doesNotMatch(render(await Journey(opts)), /Private|booking linked/);
    assert.equal(reads.length, 0);
    const read = render(await Journey({ ...opts, deals: true }));
    assert.match(read, /booking linked/);
    assert.doesNotMatch(read, /Payment recorded/);
    const full = render(
      await Journey({ ...opts, deals: true, financial: true }),
    );
    assert.match(full, /Payment recorded/);
    assert.ok(
      reads.every((r) =>
        r.conditions.some(
          ([op, c, value]) =>
            op === "eq" && c === "organization_id" && value === org,
        ),
      ),
    );
  },
);
test(
  prefix +
    "rehearsal needs a current workspace and a live manual route and never writes",
  async () => {
    const state = { org, units: 1, routes: [] };
    const { rehearse } = load("app/dashboard/pilot-launch/rehearse.ts", {
      "./readiness": { pilotSetup: async () => state },
      "@/lib/engagement/phone": load("lib/engagement/phone.ts"),
      "@/lib/geo/geo-tag-contract": load("lib/geo/geo-tag-contract.ts"),
    });
    const form = new FormData();
    form.set("area", "noida");
    form.set("workspace", org);
    assert.ok((await rehearse(null, form)).error);
    state.routes.push({
      geoTag: "noida",
      assignmentAgentUserId: "advisor",
      assignmentAgentName: "Advisor A",
    });
    const receipt = await rehearse(null, form);
    assert.equal(receipt.org, org);
    assert.equal(receipt.advisor, "Advisor A");
    assert.notEqual((await rehearse(receipt, form)).id, receipt.id);
    form.delete("workspace");
    assert.ok((await rehearse(receipt, form)).error);
    for (const f of [
      "page.tsx",
      "rehearse.ts",
      "readiness.ts",
      "Rehearsal.tsx",
    ])
      assert.doesNotMatch(
        source("app/dashboard/pilot-launch/" + f),
        /\.insert\(|\.update\(|\.upsert\(|\.delete\(|fetch\(|leadCount|#demo|from\("leads"\)/,
      );
  },
);
test(
  prefix +
    "old leads never qualify for setup, inactive advisors and automatic routes excluded",
  async () => {
    let owner = true;
    const agent = {
      user_id: "a",
      membership_status: "active",
      agent_status: "active",
    };
    const path = "app/dashboard/pilot-launch/readiness.ts";
    const { client } = dbFixture({ inventory_units: [{ id: "unit" }] });
    const route = {
      assignmentAgentUserId: "a",
      status: "active",
      autoAssignmentEnabled: false,
      geoTag: "noida",
    };
    const { pilotSetup } = load(path, {
      "next/navigation": {
        redirect: () => {
          throw Error("denied");
        },
      },
      "@/lib/auth/access-control": {
        requirePermissionAccess: async () => ({
          context: {
            organization: { id: org, name: "Kavyarpit Realty" },
            membership: { isOwner: owner, organizationId: org },
          },
        }),
      },
      "@/lib/supabase/server": {
        createClient: async () => ({
          ...(await client.createClient()),
          rpc: async (_, args) => {
            assert.equal(args.p_organization_id, org);
            return { data: [agent] };
          },
        }),
      },
      "@/lib/geo/geo-coverage-service": {
        getGeoCoverageOverview: async () => ({ queues: [route] }),
      },
    });
    assert.equal((await pilotSetup()).routes.length, 1);
    route.autoAssignmentEnabled = true;
    assert.equal((await pilotSetup()).routes.length, 0);
    route.autoAssignmentEnabled = false;
    agent.membership_status = "suspended";
    assert.equal((await pilotSetup()).routes.length, 0);
    owner = false;
    await assert.rejects(pilotSetup(), /denied/);
  },
);
test(
  prefix +
    "mobile primary navigation never exposes owner inbox or setup to agents",
  () => {
    const Sidebar = load("components/dashboard/DashboardSidebar.tsx", {
      "next/navigation": { usePathname: () => "/dashboard/leads" },
    }).default;
    const props = {
      isOwner: false,
      organizationName: "Kavyarpit Realty",
      permissionCodes: [
        "dashboard.view",
        "leads.view",
        "followups.view",
        "site_visits.view",
      ],
    };
    const agent = render(Sidebar(props));
    assert.doesNotMatch(agent, /channels\/whatsapp|pilot-launch/);
    const owner = render(Sidebar({ ...props, isOwner: true }));
    assert.match(owner, /channels\/whatsapp/);
    assert.match(owner, /pilot-launch/);
    assert.match(owner, /More/);
  },
);
test(
  prefix +
    "inventory counts include the 501st unit and pagination remains scoped",
  async () => {
    const inventory_units = Array.from({ length: 501 }, (_, i) => ({
      id: String(i).padStart(4, "0"),
      project_id: "qa",
      unit_number: String(i),
      unit_status: i === 500 ? "available" : "sold",
      sales_status: "open",
      property_type: "apartment",
      current_price: 10000000,
      currency: "INR",
      inventory_code: "QA-" + i,
      bedrooms: 3,
    }));
    const { reads, client } = dbFixture({
      inventory_units,
      builders: [],
      projects: [],
    });
    const Page = load("app/dashboard/inventory/page.tsx", {
      "next/navigation": {
        redirect: () => {
          throw Error("redirect");
        },
      },
      "@/app/dashboard/inventory/actions": {},
      "@/lib/supabase/server": client,
      "@/lib/auth/access-control": {
        requirePermissionAccess: async () => ({
          context: { organization: { id: org } },
          permissions: { codes: ["inventory.view"], isOwner: false },
        }),
      },
    }).default;
    const html = render(
      await Page({ searchParams: Promise.resolve({ page: "11" }) }),
    );
    assert.match(html, /QA-500/);
    assert.match(html, /1,00,00,000/);
    assert.doesNotMatch(html, /QA-499/);
    assert.ok(
      reads.every((r) =>
        r.conditions.some(
          ([op, c, v]) => op === "eq" && c === "organization_id" && v === org,
        ),
      ),
    );
  },
);
