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
      // Same test operator, separate permit. Old receipts and keys cannot cross over.
      const record = crypto.randomUUID(),
        hash = "a".repeat(64);
      await db.exec("reset role");
      await query(
        "insert into wa_review_tests(id,organization_id,actor_id,app_id,waba_id,sender_id,display_number,recipient,expires_at,purpose,login_config) values($1,$2,$3,'55555','34567','12345',$4,$5,now()+interval '45 minutes','recording','987654')",
        record,
        org,
        actor,
        route.number,
        target,
      );
      const read = async (proof = hash, app = "55555") =>
        query("select * from read_wa_evidence($1,$2)", proof, app);
      for (const role of ["anon", "authenticated"]) {
        await db.exec("reset role;set role " + role);
        await assert.rejects(read(), { code: "42501" });
        await assert.rejects(query("select guest_hash from wa_review_tests"), {
          code: "42501",
        });
      }
      await db.exec("reset role;set role service_role");
      assert.equal(await read(), undefined);
      assert.equal(
        (
          await query(
            "select claim_wa_review($1,$2,$3,'55555','34567','12345') as dest",
            record,
            org,
            actor,
          )
        ).dest,
        target,
      );
      assert.equal(
        (
          await query(
            "select claim_wa_review($1,$2,$3,'55555','34567','12345') as dest",
            record,
            org,
            actor,
          )
        ).dest,
        null,
      );
      await query(
        "update wa_review_tests set synced_at=now(),catalog_count=5,guest_hash=$1,guest_until=now()+interval '7 days' where id=$2",
        hash,
        record,
      );
      assert.equal(await read(), undefined);
      await query(
        "select wa_review_receipt('55555','34567','12345',$1,'wamid.second','accepted',$2)",
        target,
        record,
      );
      assert.equal(
        (await query("select state from wa_review_tests where id=$1", tid))
          .state,
        "read",
      );
      assert.equal(await read(hash, "55556"), undefined);
      assert.equal(await read("f".repeat(64)), undefined);
      const projected = await read();
      assert.deepEqual(Object.keys(projected).sort(), [
        "changed",
        "receipt",
        "synced",
        "total",
        "valid_until",
      ]);
      assert.equal(projected.total, 5);
      assert.equal(projected.receipt, "accepted");
      await db.exec(
        "reset role;update organization_members set is_owner=false;set role service_role",
      );
      assert.equal(await read(), undefined);
      await db.exec(
        "reset role;update organization_members set is_owner=true;set role service_role",
      );
      await query(
        "update wa_review_tests set guest_hash=$1 where id=$2",
        "b".repeat(64),
        record,
      );
      assert.equal(await read(), undefined);
      assert.equal((await read("b".repeat(64))).receipt, "accepted");
      await query(
        "update wa_review_tests set guest_until=now()-interval '1 minute' where id=$1",
        record,
      );
      assert.equal(await read("b".repeat(64)), undefined);
      await query(
        "update wa_review_tests set guest_until=null,guest_hash=null where id=$1",
        record,
      );
      assert.equal(await read("b".repeat(64)), undefined);
      // Simulate a completed review which is older than the legacy 30-day limit.
      await db.exec("reset role");
      await query(
        "update wa_review_tests set created_at=now()-interval '60 days',expires_at=now()-interval '60 days'+interval '1 hour' where id=$1",
        record,
      );
      const manage = (op, digest, prev = null, who = actor, tenant = org) =>
        query(
          "select expires::text as expiry from manage_wa_review_key($1,$2,$3,'55555',$4,$5,$6)",
          record,
          tenant,
          who,
          prev,
          op,
          digest,
        );
      for (const role of ["anon", "authenticated"]) {
        await db.exec("reset role;set role " + role);
        await assert.rejects(manage("annual", hash), { code: "42501" });
      }
      await db.exec("reset role;set role service_role");
      assert.equal(
        await manage("annual", hash, null, crypto.randomUUID()),
        undefined,
      );
      assert.equal(
        await manage("annual", hash, null, actor, crypto.randomUUID()),
        undefined,
      );
      assert.equal(await manage("annual", "bad"), undefined);
      assert.equal(await manage("unlimited", hash), undefined);
      const year = await manage("annual", hash);
      assert.ok(year.expiry);
      const timing = await query(
        "select guest_until=guest_issued_at+interval '1 year' as annual, expires_at<now() as closed from wa_review_tests where id=$1",
        record,
      );
      assert.deepEqual(timing, { annual: true, closed: true });
      assert.deepEqual(
        Object.keys(await read()).sort(),
        Object.keys(projected).sort(),
      );
      assert.equal(await manage("issue", "d".repeat(64)), undefined);
      await assert.rejects(
        query(
          "update wa_review_tests set guest_until=guest_until+interval '1 day' where id=$1",
          record,
        ),
        { code: "23514" },
      );
      await db.exec(
        "reset role;update organization_members set is_owner=false;set role service_role",
      );
      assert.equal(await read(), undefined);
      assert.equal(
        await manage("annual", "e".repeat(64), year.expiry),
        undefined,
      );
      await db.exec(
        "reset role;update organization_members set is_owner=true;set role service_role",
      );
      const short = await manage("issue", "d".repeat(64), year.expiry);
      assert.ok(short.expiry);
      assert.equal(
        (
          await query(
            "select guest_until=guest_issued_at+interval '7 days' as week from wa_review_tests where id=$1",
            record,
          )
        ).week,
        true,
      );
      assert.equal(await read(), undefined);
      assert.equal((await read("d".repeat(64))).receipt, "accepted");
      assert.equal(await manage("revoke", null, year.expiry), undefined);
      assert.equal((await manage("revoke", null, short.expiry)).expiry, null);
      assert.equal(await read("d".repeat(64)), undefined);
    });
  },
);
