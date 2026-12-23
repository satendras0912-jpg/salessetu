import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { replay } from "../security/replay.mjs";
import { harness, target } from "./provider-fixture.mjs";

test(
  "Kavyarpit Realty • offline voice controls, DNC, limit and scoring",
  { timeout: 180000 },
  async () => {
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
        "insert into organizations(id,name,slug,organization_type) values($1,'Kavyarpit Realty Pvt Ltd','journey','brokerage')",
        [org],
      );
      await one(
        "insert into organization_members(organization_id,user_id,is_owner) values($1,$2,true),($1,$3,false)",
        [org, owner, agent],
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
      const weights = {
        enquiry_confirmation: 10,
        budget_range: 20,
        purchase_timeline: 25,
        purchase_purpose: 10,
        unit_preference: 5,
        financing_requirement: 5,
        site_visit_interest: 25,
      };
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
 values($1,$2,$3,$3,'single_choice',$4,true,$5,$6,$7)`,
          [
            org,
            schema,
            code,
            index,
            JSON.stringify({ allowed_values: [answer] }),
            JSON.stringify({ [answer]: weights[code] }),
            weights[code],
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

      const control = (who, op, cap = 1, style = "hindi") =>
        value("select voice_controls($1,$2,$3,$4,$5)", [
          org,
          who,
          op,
          cap,
          style,
        ]);
      const usage = () => value("select voice_month($1)", [org]);
      await one(
        "insert into tenant_voice_setup(organization_id,enabled,legal_name,entity_type) values($1,true,'Kavyarpit Realty Pvt Ltd','private_limited')",
        [org],
      );
      assert.equal(await control(agent, "settings"), false);
      assert.equal(await control(owner, "resume"), false);
      assert.equal(await control(owner, "settings", 1001), false);
      assert.equal(await control(owner, "settings", 2, "unknown"), false);
      assert.equal(await control(owner, "settings"), true);
      assert.equal(await control(owner, "resume"), false);
      for (const who of ["anon", "authenticated"]) {
        assert.equal(
          await value(
            "select has_table_privilege($1,'public.voice_pilot_debits','select')",
            [who],
          ),
          false,
        );
        assert.equal(
          await value(
            "select bool_or(has_function_privilege($1,oid,'execute')) from pg_proc where proname in ('voice_month','reserve_voice_pilot','voice_controls','stop_voice_contact')",
            [who],
          ),
          false,
        );
      }
      await one(
        "update tenant_voice_setup set phase='linked',sub_auth_id='SA_Fixture',parent_auth_id='MA_Fixture',sealed_token='mock',agent_ref='agent-001',caller_id=$2,connection_id=$3,checked_at=now(),kyc_state='verified',calls_blocked=false where organization_id=$1",
        [org, sender, connection],
      );
      const authorize = () =>
        one(
          "update tenant_voice_setup set pilot_authorized=true where organization_id=$1",
          [org],
        );
      await authorize();
      assert.equal(await control(owner, "settings", 0), true);
      assert.equal(await control(owner, "resume", 0), false);
      assert.equal(await control(owner, "settings"), true);
      assert.equal(await control(owner, "resume"), true);
      assert.equal(await control(owner, "pause"), true);
      assert.equal(
        await value("select owner_enabled from tenant_voice_setup"),
        false,
      );
      assert.equal(await control(owner, "resume"), true);
      await one(
        "update tenant_voice_setup set pilot_authorized=false where organization_id=$1",
        [org],
      );
      assert.equal(
        await value("select owner_enabled from tenant_voice_setup"),
        false,
      );
      await authorize();
      assert.equal(await control(owner, "resume"), true);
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

      const reserve = (sub = "SA_Fixture") =>
        value(
          "select reserve_voice_pilot($1,$2,$3,$4,$5,'agent-001',$6,'hindi')",
          [org, attempt, target, connection, sub, sender],
        );
      assert.equal(await reserve("SA_Mismatch"), false);
      await one(
        "insert into ai_call_suppression_list(organization_id,phone_number,suppression_type) values($1,$2,'do_not_call')",
        [org, target],
      );
      assert.equal(await reserve(), false);
      await one(
        "update ai_call_suppression_list set is_active=false where organization_id=$1",
        [org],
      );
      await one("insert into voice_pilot_debits values($1,$2,now())", [
        randomUUID(),
        org,
      ]);
      assert.equal(await reserve(), false);
      await role("postgres");
      await db.exec(
        "update voice_pilot_debits set reserved_at=now()-interval '2 months'",
      );
      await role("service_role");
      assert.equal((await usage()).reserved, 0);
      assert.equal(await reserve(), true);
      assert.equal(await reserve(), false);
      assert.equal((await usage()).pending, 1);
      assert.equal(
        await value("select maximum_attempts from ai_call_jobs where id=$1", [
          job.id,
        ]),
        1,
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

      await one(
        "select complete_ai_call_attempt($1,'completed',null,65,null,0.0323,'USD')",
        [attempt],
      );
      const month = await usage();
      assert.equal(month.reserved, 1);
      assert.equal(month.seconds, 65);
      assert.equal(month.usd, 0.0323);
      assert.equal(month.pending, 0);
      assert.equal(month.scored, 1);
      assert.equal(month.average, 100);
      assert.equal(await control(owner, "settings", 2, "hinglish"), true);
      assert.equal(
        await value("select pilot_authorized from tenant_voice_setup"),
        false,
      );
      assert.equal(await control(owner, "resume", 2, "hinglish"), false);
      const block = (who) =>
        value("select stop_voice_contact($1,$2,$3,$4)", [
          org,
          who,
          buyer,
          target,
        ]);
      assert.equal(await block(agent), false);
      assert.equal(await block(owner), true);
      assert.equal(
        await value("select do_not_call from leads where id=$1", [buyer]),
        true,
      );
      assert.equal(
        await value(
          "select is_active from ai_call_suppression_list where lead_id=$1",
          [buyer],
        ),
        true,
      );
      assert.equal(
        await value(
          "select consent_status from ai_call_consents where lead_id=$1 order by created_at desc limit 1",
          [buyer],
        ),
        "withdrawn",
      );
    });
  },
);

import ts from "typescript";
import vm from "node:vm";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";

function compile(path) {
  const exports = {};
  const js = ts.transpileModule(
    readFileSync(new URL("../../" + path, import.meta.url), "utf8"),
    {
      fileName: path,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  vm.runInNewContext(js, {
    exports,
    require(name) {
      if (name === "react/jsx-runtime") return jsx;
      if (name === "./actions")
        return {
          voiceSetupAction: () => {
            throw Error("No writes");
          },
        };
      throw Error(name);
    },
  });
  return exports;
}
test("Kavyarpit dashboard defaults to off and separates owner controls from approval", () => {
  const { VoiceControls } = compile(
    "app/dashboard/channels/voice-controls.tsx",
  );
  const conf = {
    org: randomUUID(),
    business: "Kavyarpit Realty Pvt Ltd",
    limit: 0,
    ownerEnabled: false,
    style: "hindi",
    approved: false,
    ready: false,
    operational: false,
    usage: {
      reserved: 0,
      missing: 0,
      seconds: 0,
      usd: 0,
      scored: 0,
      pending: 0,
      average: null,
      stops: 0,
    },
  };
  const html = (extra) =>
    renderToStaticMarkup(VoiceControls({ ...conf, ...extra }));
  assert.match(html({}), /Kavyarpit Realty Pvt Ltd/);
  assert.doesNotMatch(html({}), /Enable test controls/);
  assert.match(html({ style: "hinglish" }), /Namaste/);
  assert.doesNotMatch(
    html({ approved: true, operational: true, limit: 1, usage: null }),
    /Enable test controls/,
  );
  assert.match(
    html({ approved: true, operational: true, limit: 1 }),
    /Enable test controls/,
  );
  assert.match(html({ ownerEnabled: true }), /Pause test calls/);
  assert.match(
    html({ usage: { ...conf.usage, seconds: 65, usd: 0.0323, missing: 1 } }),
    /Partial totals/,
  );
});
test("Kavyarpit transcripts require current, prior consent. Provider totals preserve missing data", () => {
  const { usageFields, transcriptAllowed, protectedText } = compile(
    "lib/voice/results.ts",
  );
  const allowed = {
    created_at: "2026-01-01",
    withdrawn_at: null,
    expires_at: null,
    consent_status: "granted",
    evidence_data: { transcript_allowed: true },
  };
  const valid = (extra) =>
    transcriptAllowed({ ...allowed, ...extra }, "2026-01-02");
  assert.equal(valid({}), true);
  for (const change of [
    { withdrawn_at: "2026-01-03" },
    { evidence_data: {} },
    { created_at: "2026-01-03" },
    { expires_at: "2020-01-03" },
    { consent_status: "unknown" },
  ])
    assert.equal(valid(change), false);
  assert.doesNotMatch(
    protectedText(
      "Buyer +91 90000 00000 a@example.invalid https://example.invalid ABCDE1234F",
    ),
    /91|@|https|ABCDE/,
  );
  assert.equal(
    usageFields({ conversation_duration: 64.4, total_cost: 3.23 })
      .requested_provider_cost,
    0.0323,
  );
  assert.equal(
    usageFields({ conversation_duration: 64.4 })
      .requested_call_duration_seconds,
    65,
  );
  for (const x of [null, undefined, -1, Infinity, "3"])
    assert.equal(usageFields({ total_cost: x }).requested_provider_cost, null);
});
test("Kavyarpit pilot rejects a mismatched receipt, honours either STOP and reuses one execution", async () => {
  const reply = {
    id: "exec-001",
    agent_id: "agent-001",
    user_number: target,
    status: "completed",
    extracted_data: {
      qualification: { do_not_call: false, unit_preference: "3bhk" },
    },
  };
  const h = harness({ ENGAGEMENT_ORG_ID: "kavyarpit" }, reply);
  const adapter = h.adapter();
  const record = await adapter.execution(reply.id);
  const result = await adapter.analyzeCall({
    providerCallId: reply.id,
    verifiedBolnaExecution: record,
    questions: [{ questionCode: "unit_preference" }],
  });
  assert.equal(result.answers[0], "3bhk");
  assert.equal(h.calls.length, 1);
  assert.equal(
    h.voice.stopRequested({
      extracted_data: { ...reply.extracted_data, do_not_call: " Yes " },
    }),
    true,
  );
  for (const change of [
    { user_number: "+919000000001" },
    { telephony_data: { from_number: target } },
  ]) {
    await assert.rejects(
      harness({ ENGAGEMENT_ORG_ID: "kavyarpit" }, { ...reply, ...change })
        .adapter()
        .execution(reply.id),
    );
  }
});
