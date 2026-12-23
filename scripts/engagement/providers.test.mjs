import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { harness,target,env } from './provider-fixture.mjs';
const call={phoneNumber:target,fromPhoneNumber:env.BOLNA_FROM_NUMBER,attemptId:'attempt',recordCall:false};
test('India calling and WhatsApp fail closed for other tenants, caller IDs, recipients or disabled settings',async()=>{
  const h=harness();
  assert.equal(h.wa.whatsappConfig('other'),null);
  assert.throws(()=>new h.voice.BolnaAdapter('other','connection'));
  assert.throws(()=>new h.voice.BolnaAdapter('org','another'));
  for(const override of [{fromPhoneNumber:null},{fromPhoneNumber:'+12025550123'},{phoneNumber:'+919000000001'},{recordCall:true}]){
    await assert.rejects(h.adapter().dispatchCall({...call,...override}));
  }
  await assert.rejects(h.wa.sendFollowup('org','+919000000001','id',{name:"buyer_update",language:"hi",body:"Synthetic"}));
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
  assert.equal(await h.wa.sendFollowup('org',target,'ref',{name:"buyer_update",language:"hi",body:"Synthetic"}),'wamid.1');
  const {url,opts}=h.calls[0];
  assert.equal(url,'https://graph.facebook.com/v23.0/123/messages');
  assert.equal(opts.redirect,'error');
  assert.equal(JSON.parse(opts.body).template.name,'buyer_update');
  assert.equal(JSON.parse(opts.body).to,target.slice(1));
  await assert.rejects(harness().wa.sendFollowup('org',target,'ref',{name:"buyer_update",language:"hi",body:"Synthetic"}));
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
