import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { operatorEnvironment, assertPrivateNetwork, assertPrivateContainers, migrationManifest, disabledBootstrapAuthSQL, NETWORK, PROJECT } from './private-stage.mjs';

test('operator child commands cannot inherit production credentials or deployment configuration',()=>{
  assert.deepEqual(operatorEnvironment({PATH:'/usr/bin',HOME:'/root',SUPABASE_ACCESS_TOKEN:'secret',DATABASE_URL:'production',NEXT_PUBLIC_SUPABASE_URL:'production',VERCEL_ENV:'production',NODE_OPTIONS:'--require malicious'}),{PATH:'/usr/bin',HOME:'/root'});
});

test('private staging rejects public bindings, unrelated services, and non-isolated networks',()=>{
  const network={Name:NETWORK,Driver:'bridge',Internal:false,Options:{'com.docker.network.bridge.host_binding_ipv4':'127.0.0.1'},Labels:{'com.salessetu.purpose':PROJECT},Containers:{a:{Name:`supabase_db_${PROJECT}`}}};
  assert.doesNotThrow(()=>assertPrivateNetwork(network));
  assert.throws(()=>assertPrivateNetwork({...network,Driver:'host'}));
  assert.throws(()=>assertPrivateNetwork({...network,Options:{...network.Options,'com.docker.network.bridge.gateway_mode_ipv4':'routed'}}));
  assert.throws(()=>assertPrivateNetwork({...network,Options:{}}));
  assert.throws(()=>assertPrivateNetwork({...network,Containers:{a:{Name:'production'}}}));
  const container={Name:`/supabase_db_${PROJECT}`,HostConfig:{NetworkMode:NETWORK},NetworkSettings:{Ports:{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'55322'}]}}};
  assert.doesNotThrow(()=>assertPrivateContainers([container]));
  for(const HostIp of ['0.0.0.0','::','147.93.111.253']) assert.throws(()=>assertPrivateContainers([{...container,NetworkSettings:{Ports:{'5432/tcp':[{HostIp,HostPort:'55322'}]}}}]));
  assert.throws(()=>assertPrivateContainers([{...container,HostConfig:{NetworkMode:'host'}}]));
});

test('staged replay keeps source names and moves the known dependency only in the disposable manifest',()=>{
  const source=['001_initial_schema.sql','036_Platform_Integration_Validation_Engine.sql','20261102093000_lead_capture_duplicate_protection.sql','20261102100000_lead_capture_reliability_guard.sql'];
  const manifest=migrationManifest(source);
  assert.equal(manifest.find(item=>item.source===source[2]).staged,'20261102100050_lead_capture_duplicate_protection.sql');
  assert.deepEqual(source,['001_initial_schema.sql','036_Platform_Integration_Validation_Engine.sql','20261102093000_lead_capture_duplicate_protection.sql','20261102100000_lead_capture_reliability_guard.sql']);
  assert.throws(()=>migrationManifest([]));
});

test('historical Auth placeholder stays disabled and compatible without changing other credentials',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`create schema auth; create table auth.users(id uuid primary key,email text,encrypted_password text,confirmation_token text,phone text,banned_until timestamptz);
      insert into auth.users values('5eec53aa-d4c3-4baf-b31e-dd4c072dde0b','bootstrap@demo.salessetu.invalid','',null,null,'infinity'),
      ('d410c001-0000-4000-8000-000000000999','other@demo.salessetu.invalid','other-fixture-hash',null,null,null);`);
    const name=(await db.query('select current_database() as name')).rows[0].name;
    await assert.rejects(db.exec(disabledBootstrapAuthSQL('wrong_database')),/identity mismatch/);
    await db.exec(disabledBootstrapAuthSQL(name));
    const rows=(await db.query('select id,encrypted_password,confirmation_token,phone,isfinite(banned_until) finite,banned_until>now() banned from auth.users order by id')).rows;
    assert.equal(rows[0].encrypted_password,'');assert.equal(rows[0].confirmation_token,'');
    assert.equal(rows[0].phone,null);assert.equal(rows[0].finite,true);assert.equal(rows[0].banned,true);
    assert.equal(rows[1].encrypted_password,'other-fixture-hash');assert.equal(rows[1].confirmation_token,null);assert.equal(rows[1].banned,null);
    await db.exec("update auth.users set encrypted_password='unexpected-credential' where id='5eec53aa-d4c3-4baf-b31e-dd4c072dde0b'");
    await assert.rejects(db.exec(disabledBootstrapAuthSQL(name)),/non-synthetic bootstrap/);
  }finally{await db.close();}
});
