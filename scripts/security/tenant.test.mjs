import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { replay } from "./replay.mjs";

test(
  "Application migrations with synthetic Auth, independent tenants and client grants",
  { timeout: 180000 },
  async (t) => {
    await replay(async (db, count) => {
      const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
      const scalar = async (sql, args = []) =>
        Object.values((await rows(sql, args))[0])[0];
      const as = async (role, user = "") => {
        assert.ok(
          ["postgres", "service_role", "authenticated", "anon"].includes(role),
        );
        await db.exec("reset role;set role " + role);
        await rows(
          "select set_config('request.jwt.claim.role',$1,false),set_config('request.jwt.claim.sub',$2,false)",
          [role, user],
        );
      };
      const total = (sql) => scalar("select count(*)::int from " + sql);
      const deny = async (sql, args = []) =>
        assert.rejects(rows(sql, args), { code: "42501" });
      const orgA = randomUUID(),
        orgB = randomUUID(),
        ownerA = randomUUID(),
        ownerB = randomUUID(),
        agent = randomUUID();
      const memberA = randomUUID(),
        memberB = randomUUID(),
        agentMember = randomUUID();
      t.diagnostic(
        count + " migrations replayed with the repository staging order",
      );

      await t.test(
        "historical public contracts only, service-role grants unchanged and internal objects restricted",
        async () => {
          const allowed =
            await rows(`select oid::regprocedure::text as signature from pg_proc where pronamespace='public'::regnamespace
        and prosecdef and has_function_privilege('anon',oid,'execute') order by proname`);
          assert.deepEqual(
            allowed.map((r) => r.signature),
            [
              "accept_customer_portal_invitation(text,uuid)",
              "check_api_rate_limit(text,text,uuid)",
              "get_admin_maintenance_status(uuid,text,text)",
              "get_mobile_app_update_status(uuid,text,text,text)",
              "ingest_inbound_message_v2(uuid,uuid,uuid,text,text,jsonb,text,text,timestamp with time zone,text,uuid,text,text,jsonb)",
              "ingest_inbound_webhook(text,text,jsonb,jsonb,uuid,uuid,text,text,text,text,inet,text,text,jsonb)",
              "record_communication_delivery_event_v2(uuid,text,text,text,jsonb,timestamp with time zone)",
              "submit_security_governance_privacy_request(uuid,text,text,text,text,text,text,text,uuid,text,jsonb,timestamp with time zone,jsonb)",
              "validate_api_key(text,text[])",
              "validate_document_share(text,text,inet,text)",
            ],
          );
          assert.equal(
            await total(
              "prior_rights where worker <> has_function_privilege('service_role',oid,'execute')",
            ),
            0,
          );
          t.diagnostic(
            "Authenticated functions restricted: " +
              (await total(
                "prior_rights where member and not has_function_privilege('authenticated',oid,'execute')",
              )),
          );
          assert.equal(
            await total(
              "prior_rights where not member and has_function_privilege('authenticated',oid,'execute')",
            ),
            0,
          );
          assert.equal(
            await total(`pg_proc where pronamespace='public'::regnamespace and prosecdef
        and (prorettype='trigger'::regtype or proname in ('enqueue_ai_call_dispatch','claim_billing_webhook',
          'ingest_lead_capture_intake','ingest_ai_call_webhook_event','claim_automation_run','claim_privacy_event'))
        and has_function_privilege('authenticated',oid,'execute')`),
            0,
          );
          assert.equal(
            await total(
              "pg_policy where polname='active_workspace_required' and not polpermissive",
            ),
            16,
          );
          for (const role of ["anon", "authenticated"]) {
            await as(role);
            for (const relation of [
              "analytics_mv_daily_org_summary",
              "lead_capture_intake",
              "ai_call_dispatch_scheduler_settings",
              "ai_call_dispositions",
              "ai_prompt_versions",
              "communication_template_variables",
            ])
              await deny("select 1 from " + relation + " limit 1");
            await deny("select public.ingest_lead_capture_intake('{}'::jsonb)");
          }
          await as("postgres");
        },
      );
      for (const id of [ownerA, ownerB, agent]) {
        await rows(
          "insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,$2,'{}','{}')",
          [id, id + "@example.invalid"],
        );
      }
      assert.equal(
        await scalar(
          "select count(*)::int from profiles where id in ($1,$2,$3)",
          [ownerA, ownerB, agent],
        ),
        3,
      );
      for (const [id, key] of [
        [orgA, "alpha"],
        [orgB, "beta"],
      ]) {
        await rows(
          "insert into organizations(id,name,slug,organization_type) values($1,$2,$2,'brokerage')",
          [id, key],
        );
        await rows(
          "insert into lead_capture_routes(organization_id,route_key,display_name) values($1,$2,$2)",
          [id, key],
        );
      }
      await rows(
        `insert into organization_members(id,organization_id,user_id,is_owner)
      values($1,$2,$3,true),($4,$5,$6,true),($7,$2,$8,false)`,
        [memberA, orgA, ownerA, memberB, orgB, ownerB, agentMember, agent],
      );
      await rows(
        "insert into member_roles(organization_member_id,role_id) select $1,id from roles where code='sales_agent'",
        [agentMember],
      );

      await as("service_role");
      await t.test(
        "Private tenant KYC, one owner claim and verified inactive binding",
        async () => {
          const start = "select begin_voice_setup($1,$2)";
          const bind =
            "select bind_voice_line($1,$2,'SA_Fixture','agent-001','+911100000000')";
          for (const role of ["anon", "authenticated"]) {
            await as(role, ownerA);
            await deny("select * from tenant_voice_setup");
            await deny("update tenant_voice_setup set pilot_authorized=true");
            await deny(start, [orgA, ownerA]);
            await deny(bind, [orgA, ownerA]);
          }
          await as("service_role");
          assert.equal(await scalar(start, [orgB, ownerB]), false);
          await rows(
            "insert into tenant_voice_setup(organization_id,legal_name,entity_type,enabled) values($1,'Test Company','private_limited',true)",
            [orgA],
          );
          assert.equal(await scalar(start, [orgA, ownerA]), false);
          for (const id of [ownerB, agent, ownerA]) {
            await rows(
              "update tenant_voice_setup set prepared_at=now(),prepared_by=$1 where organization_id=$2",
              [id, orgA],
            );
            assert.equal(await scalar(start, [orgA, id]), id === ownerA);
          }
          assert.equal(await scalar(start, [orgA, ownerA]), false);
          await rows(
            "update tenant_voice_setup set phase='linked',sub_auth_id='SA_Fixture',sealed_token='fixture',parent_auth_id='MA_Fixture' where organization_id=$1",
            [orgA],
          );
          await assert.rejects(
            rows(bind, [orgA, ownerA]),
            /binding unavailable/,
          );
          await rows(
            "update tenant_voice_setup set kyc_state='verified',calls_blocked=false,checked_at=now() where organization_id=$1",
            [orgA],
          );
          await assert.rejects(
            rows(bind, [orgA, ownerB]),
            /binding unavailable/,
          );
          await assert.rejects(
            rows(bind, [orgB, ownerB]),
            /binding unavailable/,
          );
          const conn = await scalar(bind, [orgA, ownerA]);
          assert.equal(await scalar(bind, [orgA, ownerA]), conn);
          assert.equal(
            await scalar(
              "select status from ai_call_provider_connections where id=$1 and organization_id=$2",
              [conn, orgA],
            ),
            "inactive",
          );
          assert.equal(
            await scalar(
              "select pilot_authorized from tenant_voice_setup where organization_id=$1",
              [orgA],
            ),
            false,
          );
          await assert.rejects(
            rows(
              "insert into tenant_voice_setup(organization_id,legal_name,entity_type,caller_id) values($1,'Second','llp','+911100000000')",
              [orgB],
            ),
            { code: "23505" },
          );
        },
      );
      const capture = async (route_key, phone) =>
        scalar("select public.ingest_lead_capture_intake($1::jsonb)", [
          JSON.stringify({
            route_key,
            phone,
            full_name: "Synthetic buyer",
            preferred_project: "Sample",
            idempotency_key: "same-ref",
            organization_id: orgB,
          }),
        ]);
      const a = await capture("alpha", "9000000001"),
        b = await capture("beta", "9000000002");
      assert.equal(
        a.status,
        "processed",
        JSON.stringify(
          await rows("select failure_detail from lead_capture_intake"),
        ),
      );
      assert.equal(b.status, "processed");
      await t.test(
        "service intake routes by tenant and deduplicates inside each route",
        async () => {
          assert.ok(a.lead_id && b.lead_id && a.lead_id !== b.lead_id);
          assert.equal((await capture("alpha", "9000000001")).duplicate, true);
          assert.equal(
            await scalar("select organization_id from leads where id=$1", [
              a.lead_id,
            ]),
            orgA,
          );
          assert.equal(
            await scalar("select organization_id from leads where id=$1", [
              b.lead_id,
            ]),
            orgB,
          );
        },
      );
      const followup =
        "select (public.create_follow_up_task($1,'Synthetic task',null,'call','normal',null,now()+interval '2 days',null)).id";
      for (const [leadId, org] of [
        [a.lead_id, orgA],
        [b.lead_id, orgB],
      ]) {
        await as("authenticated", org === orgA ? ownerA : ownerB);
        await rows(
          "select public.decide_manual_lead_validation($1,'approved','Test buyer verified')",
          [leadId],
        );
        await as("service_role");
        await rows(
          "insert into site_visits(lead_id,organization_id,project_name,scheduled_start_at) values($1,$2,'Sample',now()+interval '3 days')",
          [leadId, org],
        );
      }
      await t.test(
        "anonymous sessions have no CRM rows or membership RPC",
        async () => {
          await as("anon");
          assert.equal(await total("leads"), 0);
          await deny("select public.is_organization_member($1)", [orgA]);
        },
      );
      await t.test(
        "owners can create follow-ups only for their own workspace",
        async () => {
          for (const [owner, org, lead, other, foreign, otherMember] of [
            [ownerA, orgA, a.lead_id, orgB, b.lead_id, memberB],
            [ownerB, orgB, b.lead_id, orgA, a.lead_id, memberA],
          ]) {
            await as("authenticated", owner);
            assert.equal(
              await scalar("select public.is_organization_owner($1)", [org]),
              true,
            );
            assert.equal(
              await scalar("select public.get_member_organization_id($1)", [
                otherMember,
              ]),
              null,
            );
            assert.equal(
              await scalar(
                "select count(*)::int from get_my_organization_permissions($1)",
                [other],
              ),
              0,
            );
            assert.equal(await scalar("select id from leads"), lead);
            assert.equal(await total("leads"), 1);
            assert.equal(await total("site_visits"), 1);
            assert.equal(await scalar("select lead_id from site_visits"), lead);
            assert.ok(await scalar(followup, [lead]));
            await deny(followup, [foreign]);
            assert.equal(await total("follow_up_tasks"), 1);
            assert.equal(
              await scalar("select lead_id from follow_up_tasks"),
              lead,
            );
            await rows("select * from get_guide_site_visit_funnel($1)", [org]);
            assert.equal(
              (
                await rows(
                  "update leads set notes='synthetic' where id=$1 returning id",
                  [foreign],
                )
              ).length,
              0,
            );
          }
        },
      );
      await t.test(
        "agent sees own workspace only and immediately loses access on removal",
        async () => {
          await as("authenticated", agent);
          assert.equal(
            await scalar(
              "select has_organization_permission($1,'dashboard.view')",
              [orgA],
            ),
            true,
          );
          assert.equal(await total("leads"), 1);
          assert.equal(await scalar("select id from leads"), a.lead_id);
          assert.equal(
            await scalar("select is_organization_owner($1)", [orgA]),
            false,
          );
          await as("postgres");
          await rows(
            "update organization_members set membership_status='removed' where id=$1",
            [agentMember],
          );
          await as("authenticated", agent);
          assert.equal(await total("leads"), 0);
          assert.equal(await total("follow_up_tasks"), 0);
          assert.equal(await total("site_visits"), 0);
        },
      );
      await t.test(
        "suspended workspace blocks owner and leaves the other tenant operational",
        async () => {
          await as("postgres");
          await rows(
            "update organizations set status='suspended' where id=$1",
            [orgA],
          );
          await as("authenticated", ownerA);
          assert.equal(
            await scalar("select is_organization_owner($1)", [orgA]),
            false,
          );
          assert.equal(await total("leads"), 0);
          assert.equal(await total("site_visits"), 0);
          assert.equal(await total("follow_up_tasks"), 0);
          await deny(followup, [a.lead_id]);
          await as("authenticated", ownerB);
          assert.equal(await total("leads"), 1);
          assert.equal(await scalar("select id from leads"), b.lead_id);
        },
      );
    });
  },
);
