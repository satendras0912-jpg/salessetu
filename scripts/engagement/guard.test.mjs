import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import test from 'node:test';
import assert from 'node:assert/strict';

const sql = file => readFileSync(new URL('../../supabase/migrations/'+file+'.sql',import.meta.url),'utf8');
const migration = sql('20261223064456_india_engagement');
const normalize = sql('010_ai_calling_engine').split('create or replace function public.normalize_ai_call_phone(')[1].split('$$;')[0];
test('Indian contact reservations and signed status storage on isolated PostgreSQL',async t=>{
  const db=new PGlite();
  const org=randomUUID(),lead=randomUUID(),actor=randomUUID(),target='+919000000000',id=randomUUID();
  const one=async(q,args=[])=> (await db.query(q,args)).rows[0];
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table organizations(id uuid primary key,status text default 'active');
      create table organization_members(organization_id uuid,user_id uuid,is_owner boolean,membership_status text);
      create table lead_manual_validation_reviews(organization_id uuid,lead_id uuid,id uuid default gen_random_uuid(),decision text default 'approved',reviewed_at timestamptz default now()); create table ai_call_providers(provider_code text unique,provider_name text,api_base_url text,capabilities jsonb);
      create table leads(id uuid primary key,organization_id uuid,phone text,whatsapp_number text,do_not_whatsapp boolean default false,
        do_not_call boolean default false,consent_status text default 'granted',lead_status text default 'new',deleted_at timestamptz,duplicate_of_lead_id uuid);
      create table ai_call_consents(id uuid default gen_random_uuid(),organization_id uuid,lead_id uuid,consent_type text,phone_number text,
        consent_status text,withdrawn_at timestamptz,expires_at timestamptz,created_at timestamptz default now());
      create table ai_call_attempts(id uuid,organization_id uuid,status text,call_job_id uuid);
      create table ai_call_jobs(id uuid,organization_id uuid,lead_id uuid,status text,attempt_count int,source_type text,dispatch_requires_reconciliation bool,provider_connection_id uuid,phone_number text,maximum_attempts int default 1,
        call_context jsonb,created_at timestamptz default now(),scheduled_at timestamptz,expires_at timestamptz,
        started_at timestamptz,updated_at timestamptz,metadata jsonb default '{}',created_by uuid);
      create table communication_suppression_list(organization_id uuid,scope text,status text,active_from timestamptz,active_until timestamptz,normalized_value text,suppression_value text);
      create table communication_preferences(organization_id uuid,lead_id uuid,preference_status text,withdrawn_at timestamptz,expires_at timestamptz);
      create table communication_preferences_v2(organization_id uuid,contact_id uuid,consent_status text,withdrawn_at timestamptz,quiet_hours_enabled bool,service_allowed bool,marketing_allowed bool);
      create table privacy_subjects(id uuid,organization_id uuid,lead_id uuid,status text);
      create table privacy_preferences(subject_id uuid,preference_status text,quiet_hours_start time);
      create table privacy_consents(subject_id uuid,status text,expires_at timestamptz);
      create table privacy_suppressions(organization_id uuid,subject_id uuid,status text,starts_at timestamptz,expires_at timestamptz,normalized_value text);
      create function public.normalize_ai_call_phone(${normalize}$$;`);
    // Pin the clock only. Execute the actual guards and grants with synthetic rows.
    const at=hour=>migration.replaceAll("(clock_timestamp() at time zone 'Asia/Kolkata')::time","time '"+hour+"'");
    await db.exec(at('12:00'));
    await db.query('insert into organizations values($1)',[org]);
    await db.query('insert into leads(id,organization_id,phone,whatsapp_number) values($1,$2,$3,$3)',[lead,org,target]);
    await db.query("insert into organization_members values($1,$2,true,'active')",[org,actor]);
    await db.query("insert into lead_manual_validation_reviews(organization_id,lead_id) values($1,$2)",[org,lead]);
    const reserve=async (oid=org,phone=target,key=id,proof='ref on website',channel='whatsapp')=>
      (await one("select reserve_india_contact($1,$2,$3,$4,$5,$6,'buyer_update',$7) ok",[oid,lead,phone,channel,key,actor,proof])).ok;
    const event=async (state,mid='wamid.123')=>one("select record_india_whatsapp_event($1,$2,$3,$4,'Example',$5)",[org,target,mid,state,id]);
    await t.test('anonymous and ordinary sessions cannot execute or read contact history',async()=>{
      for(const role of ['anon','authenticated']){
        assert.equal((await one("select has_table_privilege($1,'engagement_messages','select') ok",[role])).ok,false);
        assert.equal((await one("select bool_or(has_function_privilege($1,oid,'execute')) ok from pg_proc where proname in ('reserve_india_contact','record_india_whatsapp_event')",[role])).ok,false);
      }
    });
    await t.test('wrong workspace, changed recipient, missing proof, suppression and revoked consent block',async()=>{
      assert.equal(await reserve(randomUUID()),false);
      await db.exec("update organizations set status='suspended'");
      assert.equal(await reserve(),false);
      await db.exec("update organizations set status='active';update lead_manual_validation_reviews set decision='hold'");
      assert.equal(await reserve(),false);
      await db.exec("update lead_manual_validation_reviews set decision='approved';update organization_members set membership_status='removed'");
      assert.equal(await reserve(),false);
      await db.exec("update organization_members set membership_status='active'");
      assert.equal(await reserve(org,'+919000000001'),false);
      assert.equal(await reserve(org,target,id,''),false);
      await db.query("insert into communication_preferences values($1,$2,'opted_out',null,null)",[org,lead]);
      assert.equal(await reserve(),false);
      await db.exec("truncate communication_preferences;update leads set consent_status='withdrawn'");
      assert.equal(await reserve(),false);
      await db.exec("update leads set consent_status='granted'");
    });
    await t.test('durable hold and 24-hour cooldown prevent attempts with fresh request IDs',async()=>{
      assert.equal(await reserve(),true);
      assert.equal(await reserve(org,target,randomUUID()),false);
      await event('read');await event('accepted');await event('sent');await event('failed');
      assert.equal((await one('select state from engagement_messages')).state,'read');
      assert.equal(await reserve(org,target,randomUUID()),false);
    });
    await t.test('duplicate inbound message and STOP do not create extra rows or allow resending',async()=>{
      await event('reply','wamid.2');await event('reply','wamid.2');await event('stop','wamid.3');
      assert.equal((await one('select count(*)::int n from engagement_messages')).n,3);
      assert.equal((await one('select do_not_whatsapp from leads')).do_not_whatsapp,true);
      await db.exec("update leads set do_not_whatsapp=false;update engagement_messages set created_at=now()-interval '3 days'");
      assert.equal(await reserve(org,target,randomUUID()),false);
    });
    await t.test('Bolna requires its own active consent and first authorized manual attempt',async()=>{
      const attempt=randomUUID(),job=randomUUID();
      const voice=()=>reserve(org,target,attempt,null,'bolna');
      assert.equal(await voice(),false);
      await db.query("insert into ai_call_jobs values($1,$2,$3,'dispatching',1,'manual',true)",[job,org,lead]);
      await db.query("update ai_call_jobs set created_by=$1,phone_number=$2,call_context=jsonb_build_object('requested_via','india_pilot_confirmation')",[actor,target]);
      await db.query("insert into ai_call_attempts values($1,$2,'dispatching',$3)",[attempt,org,job]);
      assert.equal(await voice(),false);
      await db.query("insert into ai_call_consents(organization_id,lead_id,phone_number,consent_type,consent_status) values($1,$2,$3,'outbound_ai_call','granted')",[org,lead,target]);
      await db.exec("update leads set do_not_call=true");
      assert.equal(await voice(),false);
      await db.exec("update leads set do_not_call=false");
      assert.equal(await voice(),true);
      assert.equal(await voice(),false);
    });
    await t.test('pilot claim leaves legacy and other-connection jobs untouched',async()=>{
      const job=randomUUID(),conn=randomUUID();
      await db.query("insert into ai_call_jobs(id,organization_id,lead_id,status,attempt_count,source_type,dispatch_requires_reconciliation,provider_connection_id,phone_number) values($1,$2,$3,'queued',0,'manual',false,$4,$5)",[job,org,lead,conn,target]);
      const claim=async id=>(await one("select (claim_india_pilot($1,$2,$3,'test')).id",[org,id,target])).id;
      assert.equal(await claim(conn),null);
      await db.query("update ai_call_jobs set call_context=jsonb_build_object('requested_via','india_pilot_confirmation') where id=$1",[job]);
      assert.equal(await claim(conn),null);
      await db.query("update ai_call_jobs set created_by=$1 where id=$2",[actor,job]);
      assert.equal(await claim(randomUUID()),null);
      assert.equal(await claim(conn),job);
      assert.equal(await claim(conn),null);
    });
    await t.test('19:00 IST is outside the pilot window',async()=>{
      await db.exec("truncate engagement_messages");
      const code = at('19:00').split('create function public.reserve_india_contact')[1].split('$$;')[0];
      await db.exec('create or replace function public.reserve_india_contact'+code+'$$;');
      assert.equal(await reserve(),false);
    });
  }finally{await db.close();}
});
