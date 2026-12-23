import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const target = '+919000000000';
const env = {ENGAGEMENT_ORG_ID:'org',WA_PHONE_NUMBER_ID:'123',WA_BUSINESS_ACCOUNT_ID:'456',
  WA_APP_SECRET:'x'.repeat(32),WA_VERIFY_TOKEN:'y'.repeat(32),WA_GRAPH_VERSION:'v23.0',WA_TEMPLATE_NAME:'buyer_update',
  WA_TEMPLATE_LANGUAGE:'hi',WA_ACCESS_TOKEN:'test',WA_TEST_RECIPIENT:target,WA_PILOT_ENABLED:'true',
  BOLNA_AGENT_ID:'agent-001',BOLNA_CONNECTION_ID:'connection',BOLNA_API_KEY:'test',BOLNA_TEST_RECIPIENT:target,
  BOLNA_FROM_NUMBER:'+911100000000',BOLNA_PILOT_ENABLED:'true'};
function harness(overrides={},reply={}) {
  const calls=[];
  function load(path) {
    const exports = {};
    vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../../lib/'+path+'.ts',import.meta.url),'utf8'),{
      compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
    }).outputText,{exports,Buffer,AbortSignal,process:{env:{...env,...overrides}},
      require(name){if(name==='node:crypto')return crypto;if(name.endsWith('phone'))return load('engagement/phone');if(name!=='server-only')throw Error(name);},
      async fetch(url,opts){calls.push({url,opts});return {ok:true,json:async()=>reply};}
    });
    return exports;
  }
  const wa=load('engagement/whatsapp'), voice=load('ai-calling/providers/bolna');
  return {wa,voice,calls,adapter:()=>new voice.BolnaAdapter('org','connection')};
}
const call={phoneNumber:target,fromPhoneNumber:env.BOLNA_FROM_NUMBER,attemptId:'attempt',recordCall:false};
test('India calling and WhatsApp fail closed for other tenants, caller IDs, recipients or disabled settings',async()=>{
  const h=harness();
  assert.equal(h.wa.whatsappConfig('other'),null);
  assert.throws(()=>new h.voice.BolnaAdapter('other','connection'));
  assert.throws(()=>new h.voice.BolnaAdapter('org','another'));
  for(const override of [{fromPhoneNumber:null},{fromPhoneNumber:'+12025550123'},{phoneNumber:'+919000000001'},{recordCall:true}]){
    await assert.rejects(h.adapter().dispatchCall({...call,...override}));
  }
  await assert.rejects(h.wa.sendFollowup('org','+919000000001','id'));
  assert.equal(h.calls.length,0);
  assert.equal(harness({WA_PILOT_ENABLED:'false'}).wa.whatsappConfig('org'),null);
  assert.equal(harness({BOLNA_PILOT_ENABLED:'false'}).voice.canQueueIndiaCall('org',target),false);
  assert.equal(harness({BOLNA_FROM_NUMBER:'+12025550123'}).voice.bolnaConfig('org'),null);
});
test('Bolna pins Indian origin and destination and omits profile data',async()=>{
  const h=harness({},{execution_id:'exec-001'});
  assert.equal((await h.adapter().dispatchCall({...call,metadata:{private:'secret'}})).providerCallId,'exec-001');
  assert.equal(h.calls[0].url,'https://api.bolna.ai/call');
  const body=JSON.parse(h.calls[0].opts.body);
  assert.equal(body.from_phone_number,call.fromPhoneNumber);
  assert.equal(body.recipient_phone_number,target);
  assert.ok(!h.calls[0].opts.body.includes('secret'));
  await assert.rejects(harness().adapter().dispatchCall(call));
});
test('Bolna maps questions by code and refuses unmatched or ambiguous executions',async()=>{
  const input={providerCallId:'exec-001',questions:['budget_range','unit_preference','purchase_timeline'].map(questionCode=>({questionCode}))};
  const result={id:'exec-001',agent_id:'agent-001',status:'completed',extracted_data:{qualification:{
    unit_preference:'3 BHK',budget_range:{status:'completed',confidence:0.94,objective:'1 Cr'},
    purchase_timeline:{status:'completed',confidence:0.3,objective:'now'},do_not_call:false}}};
  const h=harness({},result);
  assert.deepEqual((await h.adapter().analyzeCall(input)).answers,['1 Cr','3 BHK',null]);
  assert.equal(h.calls[0].url,'https://api.bolna.ai/executions/exec-001');
  for(const o of [{agent_id:'other'},{id:'other'},{status:'ringing'},{extracted_data:{}},{extracted_data:{do_not_call:true}}])
    await assert.rejects(harness({},{...result,...o}).adapter().analyzeCall(input));
  assert.equal(h.voice.stopRequested({extracted_data:{qualification:{do_not_call:{objective:'Yes'}}}}),true);
});
test('Meta accepts only configured templates and requires a provider receipt',async()=>{
  const h=harness({},{messages:[{id:'wamid.1'}]});
  assert.equal(await h.wa.sendFollowup('org',target,'ref'),'wamid.1');
  const {url,opts}=h.calls[0];
  assert.equal(url,'https://graph.facebook.com/v23.0/123/messages');
  assert.equal(opts.redirect,'error');
  assert.equal(JSON.parse(opts.body).template.name,'buyer_update');
  assert.equal(JSON.parse(opts.body).to,target.slice(1));
  await assert.rejects(harness().wa.sendFollowup('org',target,'ref'));
});
test('Meta verifies raw body, workspace sender and opt-outs including Hindi and buttons',()=>{
  const {wa}=harness();
  const raw=JSON.stringify({object:'whatsapp_business_account',entry:[{id:'456',changes:[{field:'messages',
    value:{metadata:{phone_number_id:'123'},statuses:[{id:'a',status:'read',recipient_id:target.slice(1)}],
    messages:[{text:{body:'STOP'}},{text:{body:'बंद करें'}},{button:{payload:'opt_out'}},{text:{body:'Floor plan please'}}].map((m,i)=>({...m,from:target.slice(1),id:String(i)}))}}]}]});
  const sig='sha256='+crypto.createHmac('sha256',env.WA_APP_SECRET).update(raw).digest('hex');
  assert.equal(wa.verifyMeta(raw,sig,env.WA_APP_SECRET),true);
  assert.equal(wa.verifyMeta(raw+' ',sig,env.WA_APP_SECRET),false);
  assert.equal(wa.verifyMeta(raw,null,env.WA_APP_SECRET),false);
  assert.equal(wa.metaEvents(raw,'456','789').length,0);
  assert.equal(wa.metaEvents(raw,'789','123').length,0);
  assert.deepEqual(Array.from(wa.metaEvents(raw,'456','123'),e=>e.state),['read','stop','stop','stop','reply']);
});
