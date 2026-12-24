import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import crypto from "node:crypto";
import vm from "node:vm";
import ts from "typescript";
import { harness, target, env } from "./provider-fixture.mjs";
const route = {
  from: env.BOLNA_FROM_NUMBER,
  agent: env.BOLNA_AGENT_ID,
  sub: "SA_Fixture",
  token: "mock",
  enabled: true,
  target,
  connection: "connection",
};
const auth = {
  VOBIZ_AUTH_ID: "MA_Fixture",
  VOBIZ_APPROVED_PARENT_ID: "MA_Fixture",
  VOBIZ_AUTH_TOKEN: "mock-parent",
  VOICE_ENCRYPTION_KEY: "1".repeat(64),
  BOLNA_PILOT_ENABLED: "true",
};
function moduleFor(
  file,
  dependencies,
  settings = auth,
  fetch = () => {
    throw Error("Unexpected network");
  },
) {
  const exports = {};
  const js = ts.transpileModule(
    readFileSync(
      new URL("../../lib/voice/" + file + ".ts", import.meta.url),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  vm.runInNewContext(js, {
    exports,
    fetch,
    process: { env: settings },
    URL,
    AbortSignal,
    Buffer,
    require(name) {
      if (name === "server-only") return {};
      if (name === "node:crypto") return crypto;
      if (!dependencies[name]) throw Error(name);
      return dependencies[name];
    },
  });
  return exports;
}
function provider(...results) {
  const calls = [];
  const api = moduleFor("vobiz", {}, auth, async (url, options) => {
    calls.push({ url, ...options });
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    const item = results.shift();
    return { ok: !!item, json: async () => item };
  });
  return { ...api, calls, p: api.parentConfig() };
}
const account = {
  parent_auth_id: auth.VOBIZ_AUTH_ID,
  auth_id: route.sub,
  enabled: true,
  kyc_mode: "customer_use",
  kyc_calls_blocked: false,
};
const status = {
  auth_id: route.sub,
  business_type: "private_limited",
  kyc_status: "verified",
  india_kyc_status: "verified",
  pan_verified_name: "Sample Private Limited",
};
const owned = {
  account_id: route.sub,
  e164: route.from,
  status: "active",
  country: "IN",
  voice_enabled: true,
  is_trial_number: false,
};
const paired = {
  agent_id: route.agent,
  phone_number: route.from,
  telephony_provider: "vobiz",
};
test("Voice configuration requires explicit workspace routes, with no shared identity or legacy fallback", async () => {
  for (const value of [
    "",
    "null",
    "bad",
    JSON.stringify({
      org: route,
      b: { ...route, sub: "SA_Beta", agent: "another", connection: "second" },
    }),
    JSON.stringify({ org: route, b: null }),
  ]) {
    assert.equal(
      harness({ BOLNA_TENANTS_JSON: value }).voice.bolnaConfig("org"),
      null,
    );
  }
  const h = harness({
    BOLNA_TENANTS_JSON: JSON.stringify({
      org: route,
      b: {
        ...route,
        sub: "SA_Beta",
        agent: "another",
        connection: "second",
        from: "+911100000002",
        enabled: false,
      },
    }),
  });
  assert.equal(h.voice.canQueueIndiaCall("org", target), true);
  assert.equal(h.voice.canQueueIndiaCall("b", target), false);
  assert.equal(h.voice.voiceRoute("b").agent, "another");
  assert.equal(h.voice.voiceRoute("other"), null);
  const blocked = harness({ blocked: true });
  await assert.rejects(
    blocked.adapter().dispatchCall({
      phoneNumber: target,
      fromPhoneNumber: route.from,
      recordCall: false,
    }),
    /Blocked/,
  );
  assert.equal(blocked.calls.length, 0);
});
test("Sub-account uses customer KYC, seals one-time token and rejects another parent", async () => {
  const data = {
    sub_account: account,
    auth_credentials: { auth_id: route.sub, auth_token: "synthetic-sub-token" },
  };
  const { p, calls, createCandidate } = provider(data, data, {
    ...data,
    sub_account: { ...account, parent_auth_id: "MA_Other" },
  });
  assert.equal(moduleFor("vobiz", {}, {}).parentConfig(), null);
  const create = () =>
    createCandidate(p, "org", "Sample", "owner@example.test", "private_limited");
  const first = await create();
  assert.equal(first.pending_sub_auth_id, route.sub);
  assert.equal(JSON.stringify(first).includes("synthetic-sub-token"), false);
  assert.notEqual(first.sealed_token, (await create()).sealed_token);
  assert.equal(JSON.parse(calls[0].body).kyc_mode, "customer_use");
  await assert.rejects(create());
});
test("Only a fresh hosted session for this sub-account may redirect", async () => {
  const link = {
    widget_url: "https://kyc.vobiz.ai/verify?token=sample",
    account_auth_id: route.sub,
    status: "link_ready",
    expires_at: new Date(Date.now() + 600000).toISOString(),
  };
  const a = provider(
    link,
    { ...link, account_auth_id: "SA_Beta" },
    { ...link, widget_url: "https://example.test/verify?token=x" },
    { ...link, expires_at: "2001-01-01" },
  );
  assert.equal(await a.hostedKyc(a.p, route.sub), link.widget_url);
  assert.equal(JSON.parse(a.calls[0].body).flow_type, "redirect");
  for (let i = 0; i < 3; i++) await assert.rejects(a.hostedKyc(a.p, route.sub));
});
test("Aggregate KYC, legal business identity and carrier clearance must agree", async () => {
  for (const [a, b, allowed] of [
    [account, status, true],
    [account, { ...status, cin_verified_name: "Mismatch" }],
    [{ ...account, kyc_calls_blocked: true }, status],
    [{ ...account, kyc_calls_blocked: undefined }, status],
    [account, { ...status, kyc_status: "partial" }],
    [account, { ...status, pan_verified_name: "Different" }],
    [account, { ...status, india_kyc_status: "failed" }],
    [account, { ...status, name_match: false }],
  ]) {
    const api = provider(a, b);
    assert.equal(
      (
        await api.checkAccount(
          api.p,
          route.sub,
          "private_limited",
          "Sample Pvt Ltd",
        )
      ).calls_blocked,
      !allowed,
    );
  }
  for (const a of [
    null,
    { ...account, kyc_mode: "personal_use" },
    { ...account, auth_id: "SA_Other" },
  ]) {
    const api = provider(a, status);
    await assert.rejects(
      api.checkAccount(api.p, route.sub, "private_limited", "Sample Pvt Ltd"),
    );
  }
});
test("Caller must be an active, non-trial Indian line owned by the sub-account and linked to this agent", async () => {
  const api = provider({ items: [owned] }, [paired]);
  await api.checkLine(api.p, route);
  assert.match(api.calls[0].url, /search=%2B91/);
  assert.equal(api.calls[1].headers["X-Auth-Token"], undefined);
  for (const [n, b] of [
    [{ account_id: "SA_Other" }, {}],
    [{ voice_enabled: false }, {}],
    [{ is_trial_number: true }, {}],
    [{}, { agent_id: "other" }],
    [{}, { telephony_provider: "another" }],
  ]) {
    const a = provider({ items: [{ ...owned, ...n }] }, [{ ...paired, ...b }]);
    await assert.rejects(a.checkLine(a.p, route));
  }
});
test("Dispatch rechecks KYC and the pairing, rejects a pause during lookup and revokes stale authorization on failure", async () => {
  const profile = {
    organization_id: "org",
    parent_auth_id: account.parent_auth_id,
    sub_auth_id: route.sub,
    phase: "linked",
    pilot_authorized: true,
    owner_enabled: true,
    monthly_call_limit: 2,
    script_style: "hindi",
    kyc_state: "verified",
    calls_blocked: false,
    connection_id: route.connection,
    agent_ref: route.agent,
    caller_id: route.from,
    entity_type: status.business_type,
    legal_name: "Sample Pvt Ltd",
  };
  const db = {
    rpc() {
      return { data: { reserved: 0 } };
    },
    from() {
      return this;
    },
    select() {
      return this;
    },
    eq(k, v) {
      if (k === "organization_id") assert.equal(v, "org");
      return this;
    },
    maybeSingle() {
      return { data: { ...profile } };
    },
    update(data) {
      Object.assign(profile, data);
      return this;
    },
    single() {
      return { data: {} };
    },
  };
  let checked = 0;
  const api = provider(account, status, account, status, null, null);
  const svc = moduleFor("tenant", {
    "@/lib/supabase/admin": { createAdminClient: () => db },
    "../ai-calling/providers/bolna": { bolnaConfig: () => route },
    "./vobiz": {
      ...api,
      checkLine() {
        if (++checked === 2) profile.pilot_authorized = false;
      },
    },
  });
  await assert.rejects(
    svc.assertDispatchReady("org", { ...route, sub: "SA_Other" }),
  );
  assert.equal(api.calls.length, 0);
  await svc.assertDispatchReady("org", route);
  await assert.rejects(svc.assertDispatchReady("org", route), /paused/);
  profile.pilot_authorized = true;
  await assert.rejects(svc.assertDispatchReady("org", route));
  assert.equal(profile.pilot_authorized, false);
  assert.equal(profile.calls_blocked, true);
  assert.equal(checked, 2);
});

test("Kavyarpit KYC requires an approved parent, consistent identities and an unambiguous session", async () => {
  const business = "Kavyarpit Realty Pvt Ltd";
  const k = {
    ...status,
    pan_verified_name: "Kavyarpit Realty Private Limited",
  };
  assert.equal(
    moduleFor(
      "vobiz",
      {},
      { ...auth, VOBIZ_APPROVED_PARENT_ID: "MA_Other" },
    ).parentConfig(),
    null,
  );
  const credentials = { auth_id: route.sub, auth_token: "dummy" };
  const brief = {
    sub_account: { id: route.sub, kyc_mode: "customer_use" },
    auth_credentials: credentials,
  };
  const api = provider(
    brief,
    { ...account, name: business, email: "fixture@example.invalid" },
    k,
    brief,
    { ...account, parent_auth_id: "MA_Other" },
    account,
    { ...k, pan_status: "failed" },
    account,
    { ...k, kyc_status: "failed" },
    account,
    k,
    account,
    { ...k, cin_verified_name: "Mismatch" },
  );
  const make = async () => {
    const saved = await api.createCandidate(
      api.p,
      "kavyarpit",
      business,
      "fixture@example.invalid",
      "private_limited",
    );
    await api.verifyCandidate(
      api.p, saved.pending_sub_auth_id, business, "fixture@example.invalid", "private_limited",
    );
    return saved;
  };
  assert.equal((await make()).pending_sub_auth_id, route.sub);
  await assert.rejects(make());
  const check = () =>
    api.checkAccount(api.p, route.sub, "private_limited", business);
  assert.equal((await check()).calls_blocked, true);
  assert.equal((await check()).kyc_state, "failed");
  assert.equal((await check()).calls_blocked, false);
  assert.equal((await check()).calls_blocked, true);
  const duplicate = provider({
    widget_url: "https://kyc.vobiz.ai/verify?token=one&token=two",
    status: "link_ready",
    account_auth_id: route.sub,
    expires_at: new Date(Date.now() + 90000).toISOString(),
  });
  await assert.rejects(duplicate.hostedKyc(duplicate.p, route.sub));
});
