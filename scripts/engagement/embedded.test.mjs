import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import crypto from "node:crypto";
import vm from "node:vm";
import ts from "typescript";
import { harness } from "./provider-fixture.mjs";
const scope = {
  org: crypto.randomUUID(),
  actor: crypto.randomUUID(),
  ticket: crypto.randomUUID(),
  app: "170001",
};
const assets = { waba_id: "856000", phone_number_id: "756000" };
const phone = "+919000000002",
  token = "fake".repeat(20),
  key = "ab".repeat(32);
const binding = {
  organization_id: scope.org,
  app_id: scope.app,
  sender_id: assets.phone_number_id,
  waba_id: assets.waba_id,
  display_number: phone,
};
const env = {
  WA_PLATFORM_APP_ID: scope.app,
  WA_PLATFORM_APP_SECRET: "Z".repeat(32),
  WA_PLATFORM_TOKEN_KEY: key,
  WA_PLATFORM_VERIFY_TOKEN: "X".repeat(45),
  WA_EMBEDDED_CONFIG_ID: "11223344",
  WA_EMBEDDED_ENABLED: "true",
  WA_EMBEDDED_TARGETS: JSON.stringify({ [scope.org]: phone }),
};
function load(file, mods = {}, extra = {}) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports,
      Buffer,
      URLSearchParams,
      URL,
      Response,
      AbortSignal,
      ...extra,
      require(n) {
        if (n === "server-only") return {};
        if (n === "node:crypto") return crypto;
        if (n in mods) return mods[n];
        throw Error(n);
      },
    },
  );
  return exports;
}
const events = load("lib/engagement/embedded-events.ts");
const wa = harness().wa;
function simulate({
  overrides = {},
  status = "PENDING",
  number = phone,
  apps = [],
  block = "",
  failure = "",
  db = null,
} = {}) {
  const calls = [],
    steps = [];
  const mod = load(
    "lib/engagement/embedded.ts",
    {
      "@/lib/supabase/admin": { createAdminClient: () => db },
      "./whatsapp": wa,
      "./embedded-events": events,
    },
    {
      process: { env: { ...env, ...overrides } },
      fetch: async (url, opts) => {
        const path = new URL(url).pathname;
        calls.push({ path, opts });
        if (
          !url.startsWith("https://graph.facebook.com/v27.0/") ||
          opts.redirect !== "error" ||
          opts.cache !== "no-store"
        )
          throw Error();
        if (path.endsWith(failure || "never")) throw Error();
        return {
          ok: true,
          json: async () =>
            path.endsWith("access_token")
              ? { access_token: token, expires_in: 50000 }
              : path.endsWith("phone_numbers")
                ? {
                    data: [
                      {
                        id: assets.phone_number_id,
                        status,
                        code_verification_status: "VERIFIED",
                        display_phone_number: number,
                      },
                    ],
                  }
                : opts.method === "GET"
                  ? { data: apps }
                  : { success: true },
        };
      },
    },
  );
  return {
    mod,
    calls,
    steps,
    run: () =>
      mod.connect(
        scope,
        assets,
        "short-lived-code",
        "385926",
        async (ctx, name, args) => {
          steps.push({ name, args });
          return name !== block;
        },
      ),
  };
}
test("Only Meta's single Cloud API completion can pass the signup listener", () => {
  const msg = { type: "WA_EMBEDDED_SIGNUP", event: "FINISH", data: assets };
  const parse = (obj, origin = "https://www.facebook.com") =>
    events.signupEvent(origin, JSON.stringify(obj));
  assert.equal(parse(msg).waba_id, assets.waba_id);
  assert.equal(parse(msg, "https://notfacebook.com"), null);
  assert.equal(parse(msg, "http://www.facebook.com"), null);
  for (const event of [
    "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING",
    "FINISH_ONLY_WABA",
    "ERROR",
  ])
    assert.equal(parse({ ...msg, event }), "error");
  assert.equal(parse({ ...msg, event: "CANCEL" }), "cancel");
  assert.equal(
    parse({ ...msg, data: { ...assets, waba_ids: ["1234"] } }),
    "error",
  );
  assert.equal(
    parse({ ...msg, data: { ...assets, waba_id: "12/phones" } }),
    "error",
  );
});
test("Existing senders, other workspaces and disabled rollouts never reach Meta", async () => {
  for (const overrides of [
    { WA_EMBEDDED_ENABLED: "false" },
    { WA_PLATFORM_TOKEN_KEY: "" },
    { WA_EMBEDDED_TARGETS: "{}" },
    { WA_EMBEDDED_TARGETS: "bad" },
  ]) {
    const f = simulate({ overrides });
    assert.equal(await f.run(), "invalid");
    assert.equal(f.calls.length, 0);
  }
  const s = simulate();
  assert.equal(s.mod.rollout("org"), null);
  assert.equal(
    await s.mod.connect(scope, assets, "short-lived-code", "999"),
    "invalid",
  );
  assert.equal(s.calls.length, 0);
});
test("No mutation for a linked provider, unmatched number, replay or unavailable reservation", async () => {
  for (const opt of [
    { apps: [{ id: "existing" }] },
    { status: "CONNECTED" },
    { number: "+919000000003" },
    { block: "reserve" },
    { block: "claim" },
  ]) {
    const s = simulate(opt);
    assert.notEqual(await s.run(), "connected");
    assert.ok(s.calls.every((c) => c.opts.method === "GET"));
    if (opt.block === "claim") assert.equal(s.calls.length, 0);
  }
});
test("Reserve before subscribe, register once and keep token bound to app, account, workspace and phone", async () => {
  const s = simulate();
  assert.equal(await s.run(), "connected");
  assert.deepEqual(
    s.steps.map((x) => x.name),
    ["claim", "reserve", "finish"],
  );
  assert.deepEqual(
    s.calls.filter((c) => c.opts.method === "POST").map((c) => c.path),
    ["/v27.0/856000/subscribed_apps", "/v27.0/756000/register"],
  );
  const box = s.steps[1].args.sealed;
  assert.equal(s.mod.unseal(binding, box, key), token);
  for (const k of Object.keys(binding))
    assert.throws(() => s.mod.unseal({ ...binding, [k]: "changed" }, box, key));
  assert.equal(JSON.stringify(s.steps).includes(token), false);
  assert.equal(JSON.stringify(s.steps).includes("385926"), false);
  for (const failure of ["subscribed_apps_disabled", "register"]) {
    const f = simulate(
      failure === "register" ? { failure } : { block: "finish" },
    );
    assert.equal(await f.run(), "review");
    assert.equal(f.steps.at(-1).name, "review");
  }
});
test("Separate platform webhook requires a signed matching workspace and never routes a foreign sender", async () => {
  const saved = [];
  const db = {
    from() {
      return this;
    },
    select() {
      return this;
    },
    eq() {
      return this;
    },
    in() {
      return this;
    },
    not() {
      return this;
    },
    is() {
      return { data: [binding] };
    },
    rpc(name, req) {
      saved.push(req);
      return { error: null };
    },
  };
  const api = load("app/api/whatsapp/platform/route.ts", {
    "@/lib/engagement/embedded": simulate({ db }).mod,
    "@/lib/engagement/whatsapp": wa,
    "@/lib/supabase/admin": { createAdminClient: () => db },
  });
  const post = async (sender, secret = env.WA_PLATFORM_APP_SECRET) => {
    const raw = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: assets.waba_id,
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: sender },
                messages: [
                  {
                    id: "wamid.demo",
                    from: "919000000000",
                    text: { body: "test" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    return api.POST(
      new Request("https://example.invalid/api/whatsapp/platform", {
        method: "POST",
        body: raw,
        headers: {
          "x-hub-signature-256":
            "sha256=" +
            crypto.createHmac("sha256", secret).update(raw).digest("hex"),
        },
      }),
    );
  };
  assert.equal((await post(assets.phone_number_id, "wrong")).status, 403);
  assert.equal((await post("90909")).status, 200);
  assert.equal(saved.length, 0);
  assert.equal((await post(assets.phone_number_id)).status, 200);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].org, scope.org);
});
import { replay } from "../security/replay.mjs";
test(
  "Private signup RPC binds a fresh number once, blocks replay and never displaces the sandbox",
  { timeout: 180000 },
  async () => {
    await replay(async (db) => {
      const actor = scope.actor,
        org = scope.org,
        ticket = scope.ticket;
      const query = async (sql, ...args) => (await db.query(sql, args)).rows[0];
      const call = async (action, who = actor, id = ticket) =>
        (
          await query(
            "select wa_signup_step($1,$2,$3,$4,$5,$6,$7,$8,$9,null) as ok",
            org,
            who,
            scope.app,
            id,
            action,
            assets.waba_id,
            assets.phone_number_id,
            phone,
            "x".repeat(88),
          )
        ).ok;
      await query(
        "insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,'test@example.invalid','{}','{}')",
        actor,
      );
      await query(
        "insert into organizations(id,name,slug,organization_type) values($1,'Fixture','wa-setup','brokerage')",
        org,
      );
      await query(
        "insert into organization_members(organization_id,user_id,is_owner) values($1,$2,true)",
        org,
        actor,
      );
      await db.exec("set role authenticated");
      await assert.rejects(call("begin"), { code: "42501" });
      for (const table of ["wa_signup_sessions", "wa_platform_connections"])
        await assert.rejects(query("select * from " + table), {
          code: "42501",
        });
      await db.exec("reset role;set role service_role");
      await query(
        "insert into whatsapp_accounts(organization_id,waba_id,sender_id,display_number) values($1,'4567','7654',$2)",
        org,
        phone,
      );
      assert.equal(await call("begin"), false);
      await db.exec(
        "reset role;delete from whatsapp_accounts;set role service_role",
      );
      assert.equal(await call("begin", crypto.randomUUID()), false);
      assert.equal(await call("begin"), true);
      assert.equal(await call("claim", actor, crypto.randomUUID()), false);
      assert.equal(await call("claim"), true);
      assert.equal(await call("claim"), false);
      assert.equal(await call("cancel"), true);
      assert.equal(await call("claim"), false);
      const fresh = crypto.randomUUID();
      const go = (action) => call(action, actor, fresh);
      assert.equal(await go("begin"), true);
      assert.equal(await go("claim"), true);
      assert.equal(await go("reserve"), true);
      assert.equal(await go("reserve"), false);
      assert.equal(
        (
          await query(
            "select enabled from whatsapp_accounts where organization_id=$1",
            org,
          )
        ).enabled,
        false,
      );
      assert.equal(await go("finish"), true);
      assert.equal(await go("finish"), false);
      assert.equal(await go("begin"), false);
      const row = await query(
        "select enabled,send_enabled,sandbox from whatsapp_accounts where organization_id=$1",
        org,
      );
      assert.deepEqual(
        [row.enabled, row.send_enabled, row.sandbox],
        [true, false, false],
      );
    });
  },
);

test("Recording login accepts an SDK user token without exchanging it or registering a number", async () => {
  const embedded = load(
    "lib/engagement/embedded.ts",
    {
      "@/lib/supabase/admin": {},
      "./whatsapp": wa,
      "./embedded-events": events,
    },
    { process: { env } },
  );
  const rec = load(
    "lib/engagement/recording.ts",
    { "./embedded": embedded },
    { fetch: () => assert.fail("unexpected network call") },
  );
  const ctx = {
    org: scope.org,
    cfg: { app: scope.app, key },
    data: { id: scope.ticket },
    route: {
      waba: assets.waba_id,
      sender: assets.phone_number_id,
      number: phone,
    },
  };
  const box = await rec.sessionKey(ctx, token, "token");
  assert.ok(!box.includes(token));
  assert.equal(rec.recordingCredential(ctx, box), token);
  assert.throws(() =>
    rec.recordingCredential({ ...ctx, data: { id: crypto.randomUUID() } }, box),
  );
  await assert.rejects(rec.sessionKey(ctx, "short", "token"));
});
