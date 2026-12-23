import test from "node:test";
import assert from "node:assert/strict";
import { harness, target } from "./provider-fixture.mjs";
import { replay } from "../security/replay.mjs";
const route = {
  sender: "12345",
  waba: "34567",
  version: "v27.0",
  number: "+15551234567",
  sandbox: true,
  enabled: false,
};
const credential = "a".repeat(84);
function fixture(name = "hello_world") {
  return harness({}, (url) =>
    String(url).includes("phone_numbers")
      ? { data: [{ id: route.sender, display_phone_number: route.number }] }
      : String(url).includes("message_templates")
        ? {
            data: [
              {
                name,
                language: "en_US",
                status: "APPROVED",
                components: [{ type: "BODY", text: "Hello" }],
              },
            ],
          }
        : { messages: [{ id: "wamid.example" }] },
  );
}
test("Review catalog and dispatch require matching test sender and approved English hello_world", async () => {
  const { wa, calls } = fixture();
  for (const change of [
    { sandbox: false },
    { enabled: true },
    { sender: "54321" },
    { number: "+15559999999" },
  ])
    await assert.rejects(wa.reviewCatalog({ ...route, ...change }, credential));
  await assert.rejects(wa.reviewCatalog(route, "short"));
  const denied = () => assert.fail("unexpected reservation");
  assert.equal(
    await fixture("order").wa.sendReview(route, credential, "ref", denied),
    null,
  );
  assert.equal(
    await wa.sendReview(route, credential, "ref", async () => null),
    null,
  );
  assert.equal(
    await wa.sendReview(route, credential, "ref", async () => "invalid"),
    null,
  );
  assert.equal(
    (await wa.sendReview(route, credential, "ref", async () => target)).id,
    "wamid.example",
  );
  const sent = calls.filter((c) => c.opts.method === "POST");
  assert.equal(sent.length, 1);
  assert.equal(
    String(sent[0].url),
    "https://graph.facebook.com/v27.0/12345/messages",
  );
  const body = JSON.parse(sent[0].opts.body);
  assert.equal(body.to, target.slice(1));
  assert.deepEqual(body.template, {
    name: "hello_world",
    language: { code: "en_US" },
  });
});
test(
  "Only a live, scoped, service-side claim can send once and receipts cannot regress",
  { timeout: 180000 },
  async () => {
    await replay(async (db) => {
      const org = crypto.randomUUID(),
        actor = crypto.randomUUID(),
        tid = crypto.randomUUID();
      const query = async (sql, ...args) => (await db.query(sql, args)).rows[0];
      await query(
        "insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,'test@example.invalid','{}','{}')",
        actor,
      );
      await query(
        "insert into organizations(id,name,slug,organization_type) values($1,'Fixture','review-sandbox','brokerage')",
        org,
      );
      await query(
        "insert into organization_members(organization_id,user_id,is_owner) values($1,$2,true)",
        org,
        actor,
      );
      await query(
        "insert into whatsapp_accounts(organization_id,waba_id,sender_id,display_number) values($1,'4567','7654','+15551234568')",
        org,
      );
      await query(
        "insert into wa_review_tests(id,organization_id,actor_id,app_id,waba_id,sender_id,display_number,recipient,created_at,expires_at) values($1,$2,$3,'55555','34567','12345',$4,$5,now()-interval '1 hour',now()-interval '1 minute')",
        tid,
        org,
        actor,
        route.number,
        target,
      );
      const claim = async (who = actor, src = route.sender) =>
        (
          await query(
            "select claim_wa_review($1,$2,$3,'55555','34567',$4) as dest",
            tid,
            org,
            who,
            src,
          )
        ).dest;
      await db.exec("set role authenticated");
      await assert.rejects(claim(), { code: "42501" });
      await assert.rejects(query("select * from wa_review_tests"), {
        code: "42501",
      });
      await db.exec("reset role;set role service_role");
      assert.equal(await claim(), null);
      await db.exec(
        "reset role;update wa_review_tests set expires_at=now()+interval '1 hour';set role service_role",
      );
      assert.equal(await claim(crypto.randomUUID()), null);
      assert.equal(await claim(actor, "54321"), null);
      assert.equal(await claim(), target);
      assert.equal(await claim(), null);
      const receipt = async (
        state,
        sender = route.sender,
        mid = "wamid.example",
      ) => {
        await query(
          "select wa_review_receipt('55555','34567',$1,$2,$3,$4,$5)",
          sender,
          target,
          mid,
          state,
          tid,
        );
        return (await query("select state from wa_review_tests")).state;
      };
      assert.equal(await receipt("sent", "11111"), "held");
      assert.equal(await receipt("delivered"), "delivered");
      assert.equal(await receipt("accepted"), "delivered");
      assert.equal(
        await receipt("read", route.sender, "wamid.wrong"),
        "delivered",
      );
      assert.equal(await receipt("read"), "read");
      assert.equal(await receipt("failed"), "read");
    });
  },
);
