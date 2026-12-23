import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { replay } from "../security/replay.mjs";
import { harness, target } from "./provider-fixture.mjs";

test(
  "Indian buyer journey on the application schema with simulated provider responses",
  { timeout: 180000 },
  async (t) => {
    await replay(async (db) => {
      const org = randomUUID(),
        owner = randomUUID(),
        agent = randomUUID(),
        sender = "+911100000000",
        connection = randomUUID(),
        schema = randomUUID(),
        script = randomUUID();
      const one = async (sql, params = []) =>
        (await db.query(sql, params)).rows[0];
      const value = async (sql, params) =>
        Object.values(await one(sql, params))[0];
      const role = async (role, uid = "") => {
        assert.ok(["service_role", "authenticated", "postgres"].includes(role));
        await db.exec("reset role;set role " + role);
        await one(
          "select set_config('request.jwt.claim.role',$1,false),set_config('request.jwt.claim.sub',$2,false)",
          [role, uid],
        );
      };
      // Pin only the local wall clock in the two time-limited RPCs.
      const migration = readFileSync(
        new URL(
          "../../supabase/migrations/20261223064456_india_engagement.sql",
          import.meta.url,
        ),
        "utf8",
      );
      for (const name of ["reserve_india_contact", "claim_india_pilot"]) {
        const def = migration
          .split("create function public." + name)[1]
          .split("$$;")[0];
        await db.exec(
          "create or replace function public." +
            name +
            def.replaceAll(
              "(clock_timestamp() at time zone 'Asia/Kolkata')::time",
              "time '12:00'",
            ) +
            "$$;",
        );
      }
      for (const id of [owner, agent])
        await one(
          "insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,$2,'{}','{}')",
          [id, id + "@example.invalid"],
        );
      await one(
        "insert into organizations(id,name,slug,organization_type) values($1,'Fixture','journey','brokerage')",
        [org],
      );
      await one(
        "insert into organization_members(organization_id,user_id,is_owner) values($1,$2,true),($1,$3,false)",
        [org, owner, agent],
      );
      const profile = await value(
        "insert into assignment_agent_profiles(organization_id,user_id,display_name) values($1,$2,'Test agent') returning id",
        [org, agent],
      );
      await one(
        "insert into lead_capture_routes(organization_id,route_key,display_name) values($1,'journey','Sample')",
        [org],
      );
      await one(
        "insert into ai_call_provider_connections(id,organization_id,provider_id,connection_name,outbound_phone_number) select $1,$2,id,'Test',$3 from ai_call_providers where provider_code='bolna'",
        [connection, org, sender],
      );
      await one(
        "insert into ai_call_script_templates(id,organization_id,template_code,template_name,status,opening_message,system_prompt,allow_recording) values($1,$2,'sample','Test','active','Sample','Test',false)",
        [script, org],
      );
      await one(
        "insert into ai_call_qualification_schemas(id,organization_id,schema_code,schema_name,status) values($1,$2,'sample','Test','active')",
        [schema, org],
      );
      const answers = {
        enquiry_confirmation: "yes",
        unit_preference: "3bhk",
        budget_range: "1_to_2_cr",
        purchase_purpose: "self_use",
        purchase_timeline: "three_months",
        financing_requirement: "loan",
        site_visit_interest: "site_visit",
      };
      const questions = Object.keys(answers).map((questionCode) => ({
        questionCode,
      }));
      for (const [index, [code, answer]] of Object.entries(answers).entries())
        await one(
          `insert into ai_call_qualification_questions(organization_id,qualification_schema_id,question_code,question_text,question_type,sequence_number,is_required,validation_rules,scoring_rules,maximum_score)
 values($1,$2,$3,$3,'single_choice',$4,true,$5,$6,10)`,
          [
            org,
            schema,
            code,
            index,
            JSON.stringify({ allowed_values: [answer] }),
            JSON.stringify({ [answer]: 10 }),
          ],
        );
      await role("service_role");
      const capture = await value(
        "select ingest_lead_capture_intake($1::jsonb)",
        [
          JSON.stringify({
            route_key: "journey",
            phone: target,
            full_name: "Synthetic buyer",
            preferred_project: "Sample",
            idempotency_key: randomUUID(),
          }),
        ],
      );
      assert.equal(capture.status, "processed");
      const buyer = capture.lead_id;
      await one(
        "update leads set whatsapp_number=$1,consent_status='granted' where id=$2",
        [target, buyer],
      );
      const waReserve = (actor = owner) =>
        value(
          "select reserve_india_contact($1,$2,$3,'whatsapp',$4,$5,'buyer_update','synthetic opt-in reference')",
          [org, buyer, target, request, actor],
        );
      const request = randomUUID();
      assert.equal(await waReserve(), false);
      await role("authenticated", owner);
      await one(
        "select decide_manual_lead_validation($1,'approved','Test buyer verified')",
        [buyer],
      );
      await one(
        "select register_ai_call_consent($1,$2,'granted',$3,'outbound_ai_call','written','Synthetic evidence')",
        [org, target, buyer],
      );
      const job = await one(
        `select id,status from create_ai_call_job($1,$2,$3,null,$4,$5,$6,requested_call_context=>'{"requested_via":"india_pilot_confirmation"}')`,
        [org, target, buyer, connection, script, schema],
      );
      assert.equal(job.status, "queued");
      await role("service_role");
      const claim = () =>
        value("select (claim_india_pilot($1,$2,$3,'test')).id", [
          org,
          connection,
          target,
        ]);
      assert.equal(await claim(), job.id);
      assert.equal(await claim(), null);
      const attempt = await value(
        "select (start_ai_call_attempt($1,'{}',$2)).id",
        [job.id, sender],
      );
      assert.equal(
        (await value("select authorize_ai_call_dispatch($1)", [attempt]))
          .authorized,
        true,
      );
      assert.equal(
        await value(
          "select reserve_india_contact($1,$2,$3,'bolna',$4,null,null,null)",
          [org, buyer, target, attempt],
        ),
        true,
      );
      const settings = {
        ENGAGEMENT_ORG_ID: org,
        BOLNA_CONNECTION_ID: connection,
      };
      const voice = harness(settings, {
        execution_id: "exec-001",
        agent_id: "agent-001",
        status: "completed",
        extracted_data: { ...answers, do_not_call: false },
      }).adapter();
      const { providerCallId } = await voice.dispatchCall({
        attemptId: attempt,
        phoneNumber: target,
        fromPhoneNumber: sender,
        recordCall: false,
      });
      await one("select mark_ai_call_initiated($1,$2,'{}',null)", [
        attempt,
        providerCallId,
      ]);
      const result = await voice.analyzeCall({ providerCallId, questions });
      const rows = questions.map(({ questionCode }, i) => ({
        question_code: questionCode,
        raw_answer: result.answers[i],
        normalized_answer: result.answers[i],
      }));
      await one("select upsert_ai_call_qualification_responses($1,$2)", [
        attempt,
        JSON.stringify(rows),
      ]);
      const score = await one(
        "select status,recommended_action from calculate_ai_call_qualification($1)",
        [attempt],
      );
      assert.equal(score.status, "qualified_hot");
      assert.equal(
        score.recommended_action,
        "assign_agent_and_schedule_site_visit",
      );
      assert.equal(
        await value("select count(*)::int from site_visits where lead_id=$1", [
          buyer,
        ]),
        0,
      );
      const task = await value(
        "select (create_follow_up_task($1,'Confirm visit',null,'site_visit','high',null,now()+interval '15 minutes',null)).id",
        [buyer],
      );
      assert.ok(task);
      await one("select complete_ai_call_attempt($1,'completed')", [attempt]);
      await one(
        "update engagement_messages set state='synced',provider_id=$1 where id=$2",
        [providerCallId, attempt],
      );
      await role("authenticated", owner);
      await one("select manual_assign_lead($1,$2)", [buyer, profile]);
      assert.equal(
        await value("select assigned_to from leads where id=$1", [buyer]),
        agent,
      );
      await role("service_role");
      assert.equal(await waReserve(agent), false);
      // No remote workspace is connected to this isolated replay.
      const alternate = randomUUID(),
        outsider = randomUUID();
      await role("postgres");
      await one(
        "insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,$2,'{}','{}')",
        [outsider, outsider + "@example.invalid"],
      );
      await one(
        "insert into organizations(id,name,slug,organization_type) values($1,'Isolation fixture','isolation-wa','brokerage')",
        [alternate],
      );
      await one(
        "insert into organization_members(organization_id,user_id,is_owner) values($1,$2,true)",
        [alternate, outsider],
      );
      await role("authenticated", owner);
      for (const table of [
        "whatsapp_accounts",
        "whatsapp_test_permits",
        "whatsapp_templates",
        "whatsapp_requests",
      ]) {
        await assert.rejects(one("select * from " + table), { code: "42501" });
      }
      await assert.rejects(
        one("select * from workspace_whatsapp_inbox($1,$2,'all','',0)", [
          org,
          owner,
        ]),
        { code: "42501" },
      );
      await role("service_role");
      const register = (tenant, waba, phone, number) =>
        one(
          "insert into whatsapp_accounts(organization_id,waba_id,sender_id,display_number) values($1,$2,$3,$4)",
          [tenant, waba, phone, number],
        );
      await register(org, "1001", "2001", "+15550000001");
      await assert.rejects(
        register(alternate, "1002", "2001", "+15550000002"),
        { code: "23505" },
      );
      await assert.rejects(
        register(alternate, "1001", "2002", "+15550000002"),
        { code: "23505" },
      );
      await assert.rejects(
        register(alternate, "1002", "2002", "+15550000001"),
        { code: "23505" },
      );
      await register(alternate, "1002", "2002", "+15550000002");
      await role("postgres");
      const testFunction = await value(
        "select pg_get_functiondef('public.reserve_whatsapp_test(uuid,uuid,text,text,uuid)'::regprocedure)",
      );
      await db.exec(
        testFunction.replace(
          "(clock_timestamp() at time zone 'Asia/Kolkata')::time",
          "time '12:00'",
        ),
      );
      const testPhone = "+918000000001";
      const inboundId = await value(
        "insert into engagement_messages(organization_id,phone,channel,state,provider_id) values($1,$2,'whatsapp','reply','wamid.testin') returning id",
        [org, testPhone],
      );
      const permit = await value(
        "insert into whatsapp_test_permits(organization_id,actor_id,inbound_id,waba_id,sender_id,expires_at) values($1,$2,$3,'1001','2001',now()+interval '15 minutes') returning id",
        [org, owner, inboundId],
      );
      const tryTest = (tenant, who, from = "2001") =>
        value("select reserve_whatsapp_test($1,$2,'1001',$3,$4)", [
          tenant,
          who,
          from,
          permit,
        ]);
      await role("authenticated", owner);
      await assert.rejects(tryTest(org, owner), { code: "42501" });
      await role("service_role");
      await assert.rejects(
        one("delete from whatsapp_test_permits where id=$1", [permit]),
        { code: "42501" },
      );
      assert.equal(await tryTest(org, agent), null);
      assert.equal(await tryTest(alternate, outsider), null);
      assert.equal(await tryTest(org, owner, "2002"), null);
      await role("postgres");
      await one(
        "update whatsapp_test_permits set created_at=now()-interval '10 minutes',expires_at=now()-interval '1 minute' where id=$1",
        [permit],
      );
      assert.equal(await tryTest(org, owner), null);
      await one(
        "update whatsapp_test_permits set created_at=now(),expires_at=now()+interval '10 minutes' where id=$1",
        [permit],
      );
      await one(
        "update whatsapp_accounts set sandbox=false where organization_id=$1",
        [org],
      );
      assert.equal(await tryTest(org, owner), null);
      await one(
        "update whatsapp_accounts set sandbox=true where organization_id=$1",
        [org],
      );
      await role("service_role");
      assert.equal(await tryTest(org, owner), testPhone);
      assert.equal(await tryTest(org, owner), null);
      await one(
        "select record_india_whatsapp_event($1,$2,'wamid.out_test','delivered',null,$3)",
        [org, testPhone, permit],
      );
      assert.equal(
        await value("select state from engagement_messages where id=$1", [
          permit,
        ]),
        "delivered",
      );
      await role("postgres");
      await one("delete from engagement_messages where id in ($1,$2)", [
        permit,
        inboundId,
      ]);
      await role("service_role");
      const sync = (tenant, waba, phone, items) =>
        one("select sync_workspace_whatsapp($1,$2,$3,$4)", [
          tenant,
          waba,
          phone,
          JSON.stringify(items),
        ]);
      const body = "Synthetic";
      const approved = [
        { name: "buyer_update", language: "hi", state: "approved", body },
      ];
      await assert.rejects(sync(org, "1002", "2002", approved), /unavailable/);
      await sync(org, "1001", "2001", approved);
      await sync(alternate, "1002", "2002", approved);
      const template = (tenant) =>
        value(
          "select id from whatsapp_templates where organization_id=$1 and source='meta'",
          [tenant],
        );
      const tid = await template(org),
        wrong = await template(alternate);
      const draft = await value(
        "insert into whatsapp_templates(organization_id,name,language,body) values($1,'buyer_update','hi','Draft') returning id",
        [org],
      );
      const reserve = (id, actor = owner, expected = body) =>
        value(
          "select reserve_workspace_whatsapp($1,'1001','2001',$2,$3,$4,$5,$6,'synthetic opt-in reference',$7)",
          [org, id, buyer, target, request, actor, expected],
        );
      assert.equal(await reserve(tid), false);
      await one(
        "update whatsapp_accounts set send_enabled=true where organization_id=$1",
        [org],
      );
      for (const testId of [draft, wrong])
        assert.equal(await reserve(testId), false);
      assert.equal(await reserve(tid, outsider), false);
      assert.equal(await reserve(tid, owner, "stale"), false);
      await sync(org, "1001", "2001", []);
      assert.equal(await reserve(tid), false);
      await sync(org, "1001", "2001", approved);
      assert.equal(await reserve(tid), true);
      assert.equal(await reserve(tid), false);
      const inbox = (tenant, who, bucket = "all") =>
        one("select * from workspace_whatsapp_inbox($1,$2,$3,'',0)", [
          tenant,
          who,
          bucket,
        ]);
      assert.equal(await inbox(org, outsider), undefined);
      assert.equal(await inbox(org, agent), undefined);
      assert.equal((await inbox(org, owner)).preview, "buyer_update");
      const inbound = (tenant, account, sender, id, event = "reply") =>
        one(
          "select receive_workspace_whatsapp($1,$2,$3,$4,$5,$6,'Private reply',null)",
          [tenant, account, sender, target, id, event],
        );
      await inbound(alternate, "1001", "2001", "wamid.reply");
      assert.equal(await inbox(alternate, outsider), undefined);
      await inbound(alternate, "1002", "2002", "wamid.reply");
      await inbound(alternate, "1002", "2002", "wamid.reply");
      assert.equal(
        Number((await inbox(alternate, outsider, "unread")).unread),
        1,
      );
      assert.equal(
        await value(
          "select lead_id from engagement_messages where organization_id=$1",
          [alternate],
        ),
        null,
      );
      assert.equal(await inbox(org, owner, "unread"), undefined);
      await one(
        "update whatsapp_accounts set send_enabled=false where organization_id=$1",
        [org],
      );
      const wa = harness(settings, { messages: [{ id: "wamid.journey" }] }).wa;
      const mid = await wa.sendFollowup(org, target, request, {
        name: "buyer_update",
        language: "hi",
        body: "Synthetic",
      });
      const event = (id, state, body = null) =>
        one("select record_india_whatsapp_event($1,$2,$3,$4,$5,$6)", [
          org,
          target,
          id,
          state,
          body,
          request,
        ]);
      await event(mid, "delivered");
      await event(mid, "accepted");
      assert.equal(
        await value("select state from engagement_messages where id=$1", [
          request,
        ]),
        "delivered",
      );
      await inbound(org, "1001", "2001", "wamid.reply");
      await inbound(org, "1001", "2001", "wamid.reply");
      assert.equal(
        await value(
          "select count(*)::int from engagement_messages where lead_id=$1 and state='reply'",
          [buyer],
        ),
        1,
      );
      await inbound(org, "1001", "2001", "wamid.stop", "stop");
      assert.equal((await inbox(org, owner, "stop")).stopped, true);
      assert.equal(await inbox(alternate, outsider, "stop"), undefined);
      assert.equal((await inbox(alternate, outsider)).preview, "Private reply");
      t.diagnostic(
        "Owner inbox, unmatched replies, per-tenant templates, opt-outs while paused and identity checks passed.",
      );
      assert.equal(
        await value("select do_not_whatsapp from leads where id=$1", [buyer]),
        true,
      );
      const visit = await value(
        "insert into site_visits(organization_id,lead_id,project_name,scheduled_start_at) values($1,$2,'Sample',now()+interval '2 days') returning id",
        [org, buyer],
      );
      assert.equal(
        await value(
          "insert into bookings(organization_id,lead_id,site_visit_id,booking_number,project_name) values($1,$2,$3,'T-01','Sample') returning booking_status",
          [org, buyer, visit],
        ),
        "draft",
      );
      t.diagnostic(
        "Test buyer qualified, agent assigned, visit scheduled, booking held for confirmation. No external requests.",
      );
    });
  },
);
