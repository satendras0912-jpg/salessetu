import { test } from 'node:test';
import assert from 'node:assert/strict';
import { operatorEnvironment, assertPrivateNetwork, assertPrivateContainers, migrationManifest, NETWORK, PROJECT } from './private-stage.mjs';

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
