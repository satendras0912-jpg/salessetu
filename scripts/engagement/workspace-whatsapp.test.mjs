import { randomUUID, createHmac } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { harness, env, target } from "./provider-fixture.mjs";
const key = randomUUID();
const other = {
  waba: "4789",
  sender: "1235",
  verify: "Q".repeat(42),
  secret: "B".repeat(32),
  token: "stub",
  version: "v27.0",
  sandbox: true,
  target,
  enabled: true,
  number: "+15550000123",
};
const options = (values = {}) => ({
  WA_TENANTS_JSON: JSON.stringify({ [key]: { ...other, ...values } }),
});
const change = (id, sender, body = "Test") => ({
  id,
  changes: [
    {
      field: "messages",
      value: {
        metadata: { phone_number_id: sender },
        messages: [{ from: target.slice(1), id: "wamid.in", text: { body } }],
      },
    },
  ],
});
const sign = (secret, raw) =>
  "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
const raw = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [
    change(env.WA_BUSINESS_ACCOUNT_ID, env.WA_PHONE_NUMBER_ID),
    change(other.waba, other.sender, "बंद करें"),
    change(other.waba, env.WA_PHONE_NUMBER_ID),
    change("0000", other.sender),
  ],
});
test("Mixed Meta webhook payload is filtered by app signature, account and phone", () => {
  const { wa } = harness(options());
  const a = wa.verifiedEvents(raw, sign(env.WA_APP_SECRET, raw)),
    b = wa.verifiedEvents(raw, sign(other.secret, raw));
  assert.equal(a.length, 1);
  assert.equal(a[0].org, "org");
  assert.equal(b.length, 1);
  assert.equal(b[0].org, key);
  assert.equal(b[0].event_state, "stop");
  assert.equal(wa.verifiedEvents(raw, null), null);
  assert.equal(wa.verifiedEvents(raw + " ", sign(other.secret, raw)), null);
  assert.equal(
    wa
      .verifiedEvents(raw, sign(env.WA_APP_SECRET, raw))
      .some((e) => e.org === key),
    false,
  );
  const shared = harness(
    options({ secret: env.WA_APP_SECRET, verify: env.WA_VERIFY_TOKEN }),
  ).wa;
  assert.equal(
    shared.verifiedEvents(raw, sign(env.WA_APP_SECRET, raw)).length,
    2,
  );
});
test("No fallback for absent routes, duplicate senders, malformed registries and disabled workspaces", () => {
  for (const cfg of [
    { WA_TENANTS_JSON: "oops" },
    options({ waba: env.WA_BUSINESS_ACCOUNT_ID }),
    options({ sender: env.WA_PHONE_NUMBER_ID }),
    options({ secret: "" }),
    options({ sandbox: "false" }),
  ]) {
    const { wa } = harness(cfg);
    assert.throws(() => wa.whatsappRoutes());
    assert.equal(wa.whatsappConfig(key), null);
  }
  assert.equal(harness().wa.whatsappConfig(key), null);
  assert.equal(
    harness(options({ enabled: false })).wa.canSendTo(key, target),
    false,
  );
  assert.equal(
    harness(options({ sandbox: false })).wa.canSendTo(key, target),
    false,
  );
  assert.equal(harness(options()).wa.canSendTo(key, "+919999999999"), false);
});
test("A selected template uses only its tenant's sender, language and authorization", async () => {
  const { wa, calls } = harness(options(), {
    messages: [{ id: "wamid.accepted" }],
  });
  await wa.sendFollowup(key, target, "ref", {
    name: "request_update",
    language: "en_US",
    body: "test",
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://graph.facebook.com/v27.0/1235/messages");
  assert.equal(calls[0].opts.headers.Authorization, "Bearer stub");
  const body = JSON.parse(calls[0].opts.body);
  assert.deepEqual(body.template, {
    name: "request_update",
    language: { code: "en_US" },
  });
  assert.ok(!JSON.stringify(body).includes("stub"));
});
test("Meta template sync follows cursors on the fixed account URL and only allows approved fixed text", async () => {
  const sample = {
    name: "confirm_visit",
    language: "hi",
    status: "APPROVED",
    components: [{ type: "BODY", text: "Time confirmed" }],
  };
  const { wa, calls } = harness(options(), (url) =>
    url.includes("phone_numbers")
      ? {
          data: [{ id: other.sender, display_phone_number: "+1 555 000 0123" }],
        }
      : url.includes("after=next")
        ? {
            data: [
              { ...sample, name: "pending", status: "PENDING" },
              {
                ...sample,
                name: "dynamic",
                components: [{ type: "BODY", text: "Hi {{1}}" }],
              },
            ],
          }
        : {
            data: [sample],
            paging: {
              next: "https://example.invalid",
              cursors: { after: "next" },
            },
          },
  );
  const route = wa.workspaceRoute(key);
  await wa.verifyNumber(route, other.number);
  await assert.rejects(wa.verifyNumber(route, target));
  const list = await wa.fetchTemplates(route);
  assert.deepEqual(
    Array.from(list, (t) => t.state),
    ["approved", "pending", "unsupported"],
  );
  assert.ok(
    calls.every(
      (c) =>
        c.url.startsWith("https://graph.facebook.com/v27.0/4789/") &&
        c.opts.redirect === "error",
    ),
  );
  await assert.rejects(
    harness(options(), {
      data: [],
      paging: { next: "invalid" },
    }).wa.fetchTemplates(route),
  );
});
test("Live route implementation verifies challenges and signed receipts with sending off", async () => {
  const { wa } = harness({ ...options(), WA_PILOT_ENABLED: "false" });
  const api = {},
    saved = [];
  const code = ts.transpileModule(
    readFileSync("app/api/whatsapp/webhook/route.ts", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  vm.runInNewContext(code, {
    exports: api,
    Buffer,
    URL,
    Response,
    require(n) {
      if (n.endsWith("whatsapp")) return wa;
      if (n.endsWith("/admin"))
        return {
          createAdminClient: () => ({
            rpc(name, data) {
              saved.push({ name, data });
              return { error: null };
            },
          }),
        };
      throw Error(n);
    },
  });
  const path = "https://example.invalid/api/whatsapp/webhook";
  const verify = async (token) =>
    api.GET(
      new Request(
        path + "?hub.mode=subscribe&hub.challenge=11&hub.verify_token=" + token,
      ),
    );
  for (const v of [other.verify, env.WA_VERIFY_TOKEN])
    assert.equal(await (await verify(v)).text(), "11");
  assert.equal((await verify("wrong")).status, 403);
  const post = async (token) =>
    api.POST(
      new Request(path, {
        method: "POST",
        body: raw,
        headers: { "x-hub-signature-256": sign(token, raw) },
      }),
    );
  assert.equal((await post("wrong")).status, 403);
  assert.equal((await post(other.secret)).status, 200);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, "receive_workspace_whatsapp");
  assert.equal(saved[0].data.org, key);
  assert.equal(saved[0].data.dest, target);
  assert.equal(saved[0].data.sender, other.sender);
  assert.equal(saved[0].data.event_state, "stop");
});

test("Temporary sandbox access checks sender and template before one reserved POST", async () => {
  const secret = "X".repeat(60);
  const pub = { ...options({ enabled: false }), WA_PILOT_ENABLED: "false" };
  const mock = (url) =>
    url.endsWith("/messages")
      ? { messages: [{ id: "wamid.test" }] }
      : url.includes("phone_numbers")
        ? { data: [{ id: other.sender, display_phone_number: other.number }] }
        : {
            data: [
              {
                name: "hello_world",
                language: "en_US",
                status: "APPROVED",
                components: [{ type: "BODY", text: "Hello World" }],
              },
            ],
          };
  const { wa, calls } = harness(pub, mock);
  let used = false;
  const run = () =>
    wa.testSandbox(key, other.number, secret, "test-id", async () => {
      if (used) return null;
      used = true;
      return target;
    });
  assert.equal((await run()).id, "wamid.test");
  assert.equal(await run(), "blocked");
  const posts = calls.filter((c) => c.opts.method === "POST");
  assert.equal(posts.length, 1);
  assert.equal(posts[0].opts.headers.Authorization, "Bearer " + secret);
  const body = JSON.parse(posts[0].opts.body);
  assert.equal(body.to, target.slice(1));
  assert.equal(body.template.name, "hello_world");
  assert.equal(body.biz_opaque_callback_data, "test-id");
  assert.ok(!JSON.stringify(body).includes(secret));
  assert.equal(wa.canSendTo(key, target), false);
  assert.equal(wa.workspaceRoute(key).token, "stub");
  for (const [cfg, fixture] of [
    [options(), mock],
    [options({ enabled: false, sandbox: false }), mock],
    [pub, () => ({ data: [] })],
    [pub, (url) => (url.includes("phone_numbers") ? mock(url) : { data: [] })],
  ]) {
    const provider = harness(cfg, fixture);
    await provider.wa.testSandbox(key, other.number, secret, "test-id", () =>
      assert.fail("must not claim"),
    );
    assert.equal(
      provider.calls.filter((c) => c.opts.method === "POST").length,
      0,
    );
  }
});
