import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";

const name = "Kavyarpit Realty Pvt Ltd";
const email = "owner@example.invalid";
const entity = "private_limited";
const org = crypto.randomUUID();
const actor = crypto.randomUUID();
const sub = "SA_Kavyarpit";
const parent = "MA_Fixture";
const env = {
  VOBIZ_AUTH_ID: parent,
  VOBIZ_APPROVED_PARENT_ID: parent,
  VOBIZ_AUTH_TOKEN: "mock",
  VOICE_ENCRYPTION_KEY: "7".repeat(64),
};
const owned = {
  auth_id: sub, parent_auth_id: parent, name, email,
  enabled: true, kyc_mode: "customer_use", kyc_calls_blocked: true,
};
const status = { auth_id: sub, business_type: entity, kyc_status: "pending" };
const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
function load(path, deps, fetch) {
  const exports = {};
  const js = ts.transpileModule(read(path), {
    fileName: path,
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(js, {
    exports, Buffer, AbortSignal, fetch, process: { env },
    require(id) {
      if (Object.hasOwn(deps, id)) return deps[id];
      throw Error("Unexpected dependency " + id);
    },
  });
  return exports;
}
const provider = fetch => load("lib/voice/vobiz.ts", {
  "server-only": {}, "node:crypto": crypto,
}, fetch);

test("Kavyarpit • recovery uses only the saved account and rejects conflicting evidence", async () => {
  let replies;
  const reads = [];
  const api = provider(async (url, opts) => {
    reads.push([url, opts.method]);
    return { ok: true, json: async () => replies.shift() };
  });
  const check = (id = sub) => api.verifyCandidate(api.parentConfig(), id, name, email, entity);
  await assert.rejects(check("../unknown"));
  assert.equal(reads.length, 0);
  for (const patch of [
    { auth_id: "SA_Mismatch" }, { parent_auth_id: "MA_Mismatch" },
    { name: "Mismatch" }, { email: "different@example.invalid" },
    { enabled: false }, { kyc_mode: "personal_use" }, { kyc_mode: undefined },
    { business_type: "individual" }, { kyc_calls_blocked: false },
  ]) {
    replies = [{ ...owned, ...patch }, status];
    await assert.rejects(check());
  }
  for (const patch of [
    { auth_id: "SA_Mismatch" }, { business_type: "individual" },
    { kyc_status: "unknown" }, { kyc_status: "verified" },
  ]) {
    replies = [owned, { ...status, ...patch }];
    await assert.rejects(check());
  }
  assert.ok(reads.every(([url, method]) => method === "GET" && url.includes("/" + sub)));
});

test("Kavyarpit • timeout after create, owner recheck and atomic linking with dispatch off", async () => {
  const db = new PGlite();
  try {
    // Minimal offline parent schema. Only voice setup routines are invoked.
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create table organizations(id uuid primary key,status text);
      create table organization_members(organization_id uuid,user_id uuid,is_owner boolean,membership_status text);
      create table ai_call_provider_connections(id uuid primary key);
      grant select on organizations,organization_members to service_role;
      set check_function_bodies = off;
    `);
    const migration = file => read("supabase/migrations/" + file + ".sql");
    await db.exec(migration("20261223074951_tenant_voice_setup"));
    await db.exec(migration("20261223165000_voice_pilot_controls"));
    await db.exec("set check_function_bodies = on");
    await db.exec(migration("20261224172000_voice_pending_subaccount"));
    const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
    await one("insert into auth.users values ($1)", [actor]);
    await one("insert into organizations values ($1,'active')", [org]);
    await one("insert into organization_members values ($1,$2,true,'active')", [org, actor]);
    await one(`insert into tenant_voice_setup(organization_id,enabled,legal_name,entity_type,prepared_by,prepared_at)
      values ($1,true,$2,$3,$4,now())`, [org, name, entity, actor]);
    for (const role of ["anon", "authenticated"]) {
      assert.equal((await one(`select has_function_privilege($1,
        'public.finish_voice_setup(uuid,uuid,text,text,text,text)','execute') as ok`, [role])).ok, false);
    }
    await db.exec("set role service_role");
    const profile = () => one("select * from tenant_voice_setup where organization_id=$1", [org]);
    // Translate only the receipt writes and two RPCs used by these server actions.
    const client = {
      from(table) {
        assert.equal(table, "tenant_voice_setup");
        const filters = {};
        const run = async () => {
          const args = [];
          function pairs(obj, sep) {
            return Object.entries(obj).map(([key, val]) => {
              assert.match(key, /^[a-z_]+$/);
              return key + "=$" + args.push(val);
            }).join(sep);
          }
          const sql = "update tenant_voice_setup set " + pairs(change, ",") +
            " where " + pairs(filters, " and ") + " returning organization_id";
          return { data: await one(sql, args) };
        };
        let change;
        return {
          update(obj) { change = obj; return this; },
          eq(key, val) { filters[key] = val; return this; },
          select() { return this; },
          single: run,
          then(resolve, reject) { return run().then(resolve, reject); },
        };
      },
      async rpc(fn, args) {
        assert.ok(["begin_voice_setup", "finish_voice_setup"].includes(fn));
        const keys = Object.keys(args).map((k, i) => {
          assert.match(k, /^[a-z_]+$/);
          return k + " => $" + (i + 1);
        });
        return one("select " + fn + "(" + keys.join(",") + ") as data", Object.values(args));
      },
    };
    const calls = [];
    const responses = [
      null,
      { sub_account: { id: sub }, auth_credentials: { auth_id: sub, auth_token: "fixture-token" } },
      null, owned, status, owned, status,
    ];
    const api = provider(async (url, options) => {
      calls.push(options.method + " " + url.replace("https://api.vobiz.ai/api/v1/", ""));
      const item = responses.shift();
      if (!item) throw Error("Simulated timeout");
      return { ok: true, json: async () => item };
    });
    const context = {
      organization: { id: org }, membership: { organizationId: org, isOwner: true },
      user: { id: actor, email },
    };
    const actions = load("app/dashboard/channels/actions.ts", {
      "next/navigation": { redirect: path => { throw Error(path); } },
      "next/cache": { revalidatePath() {} },
      "@/lib/auth/access-control": { requirePermissionAccess: async () => ({ context }) },
      "@/lib/supabase/admin": { createAdminClient: () => client },
      "@/lib/ai-calling/providers/bolna": {},
      "@/lib/voice/tenant": { setupFor: profile },
      "@/lib/voice/vobiz": api,
    });
    const submit = (step, expected, workspace = org) => {
      const form = new Map(Object.entries({
        step, org: workspace, confirm: "yes", business: name, sub: "SA_Injected",
      }));
      return assert.rejects(actions.voiceSetupAction(form), expected);
    };
    await submit("start", /unauthorized/, crypto.randomUUID());
    context.membership.isOwner = false;
    await submit("start", /unauthorized/);
    context.membership.isOwner = true;
    assert.equal(calls.length, 0);
    await submit("start", /notice=review/);
    const unknown = await profile();
    assert.equal(unknown.phase, "review");
    assert.equal(unknown.pending_sub_auth_id, null);
    await submit("recheck", /notice=unavailable/);
    await submit("start", /notice=unavailable/);
    assert.equal(calls.length, 1);
    // Reset the synthetic fixture only, for a separate post-create outage.
    await db.exec("update tenant_voice_setup set phase='invited',initiated_by=null,initiated_at=null");
    calls.length = 0;
    await submit("start", /notice=review/);
    const pending = await profile();
    assert.equal(pending.pending_sub_auth_id, sub);
    assert.equal(pending.phase, "review");
    assert.equal(pending.sub_auth_id, null);
    assert.match(pending.sealed_token, /^v1\./);
    assert.ok(!pending.sealed_token.includes("fixture-token"));
    await submit("start", /notice=unavailable/);
    context.user.id = crypto.randomUUID();
    await submit("recheck", /notice=unavailable/);
    context.user.id = actor;
    assert.equal(calls.length, 2);
    // Revocation during a verification must also be enforced in the database.
    await db.exec("reset role; update organization_members set is_owner=false; set role service_role");
    await submit("recheck", /notice=review/);
    assert.equal((await profile()).phase, "review");
    await db.exec("reset role; update organization_members set is_owner=true; set role service_role");
    await submit("recheck", /notice=linked/);
    await submit("recheck", /notice=unavailable/);
    const final = await profile();
    assert.equal(final.sub_auth_id, sub);
    assert.equal(final.pending_sub_auth_id, null);
    assert.equal(final.sealed_token, pending.sealed_token);
    assert.equal(final.kyc_state, "pending");
    assert.equal(final.connection_id, null);
    assert.equal(final.calls_blocked, true);
    assert.equal(final.owner_enabled, false);
    assert.equal(final.pilot_authorized, false);
    assert.equal(final.monthly_call_limit, 0);
    const get = "GET accounts/" + parent + "/sub-accounts/" + sub;
    const kyc = "GET sub-accounts/" + sub + "/kyc/status";
    assert.deepEqual(calls, ["POST accounts/" + parent + "/sub-accounts/", get, get, kyc, get, kyc]);
  } finally {
    await db.close();
  }
});

test("Kavyarpit • only the initiating owner sees a recovery action and no credentials render", async () => {
  const row = {
    legal_name: name, entity_type: entity, phase: "review",
    prepared_by: actor, initiated_by: actor, parent_auth_id: parent,
    pending_sub_auth_id: sub, calls_blocked: true, sealed_token: "secret-sentinel",
  };
  const view = load("app/dashboard/channels/voice-setup.tsx", {
    "react/jsx-runtime": jsx,
    "next/link": { default: ({ children }) => children },
    "./actions": { voiceSetupAction() { throw Error("unexpected submit"); } },
    "./voice-controls": { VoiceControls: () => null },
    "@/lib/voice/tenant": { setupFor: async () => row, voiceMonth: async () => null },
    "@/lib/voice/vobiz": { parentConfig: () => ({ id: parent }) },
    "@/lib/ai-calling/providers/bolna": { voiceRoute: () => null },
  }).default;
  const render = async owner => renderToStaticMarkup(await view({ org, actor: owner, email }));
  const html = await render(actor);
  assert.match(html, /Check existing Vobiz account/);
  assert.match(html, /Calling off/);
  assert.doesNotMatch(html, /secret-sentinel|SA_Kavyarpit|MA_Fixture|Create Vobiz|Continue KYC|Verify and pair/);
  assert.doesNotMatch(await render(crypto.randomUUID()), /Check existing/);
  row.pending_sub_auth_id = null;
  assert.doesNotMatch(await render(actor), /Check existing|Create Vobiz/);
});
