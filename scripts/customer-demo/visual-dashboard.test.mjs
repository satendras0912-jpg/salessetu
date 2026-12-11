import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

function load(path, require = () => ({})) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require, Date });
  return exports;
}
const { summarizeDemoVisuals, demoTaskQueue, demoAmount } = load('../../lib/demo/visual-dashboard.ts');
const lead = (id, location, qualified = true) => ({ id, full_name: `Demo ${id}`, preferred_location: location, qualification_status: qualified ? 'qualified' : 'pending', lead_temperature: 'hot', assigned_to: null, lead_source_id: id === 'C' ? null : 'web' });
const deal = (id, lead_id, status, value, probability) => ({ id, lead_id, status, quoted_price_snapshot: value, agreed_price: null, booking_probability: probability });
const fixture = {
  generatedAt: '2026-12-11T18:20:00Z',
  leads: [lead('A', 'Wave City'), lead('B', 'Siddharth Vihar'), lead('C', 'Wave City', false)],
  tasks: [
    { id: 'past', lead_id: 'A', status: 'pending', due_at: '2026-12-11T18:10:00Z' },
    { id: 'today', lead_id: 'A', status: 'rescheduled', due_at: '2026-12-11T18:25:00Z' },
    { id: 'next', lead_id: 'C', status: 'in_progress', due_at: '2026-12-11T18:35:00Z' },
    { id: 'closed', lead_id: 'B', status: 'completed', due_at: '2026-12-10T18:10:00Z' },
    { id: 'foreign', lead_id: 'HIDDEN', status: 'pending', due_at: '2026-12-10T18:10:00Z' },
  ],
  visits: [{ lead_id: 'A', status: 'completed' }, { lead_id: 'A', status: 'scheduled' }, { lead_id: 'B', status: 'cancelled' }],
  deals: [deal('1', 'A', 'open', '15000000', 50), deal('2', 'A', 'negotiation', 10000000, 75), deal('3', 'B', 'won', 8000000, 100), deal('4', 'HIDDEN', 'open', 999999999, 100)],
  sources: [{ id: 'web', name: 'Demo website' }],
};

test('visual funnel counts distinct visible buyers and weighted pipeline excludes won or hidden deals', () => {
  const model = summarizeDemoVisuals(fixture);
  assert.deepEqual(Array.from(model.funnel, item => item.count), [3, 2, 1, 2, 1]);
  assert.equal(model.pipelineValue, 25000000);
  assert.equal(model.weightedValue, 15000000);
  assert.equal(model.activeTasks.length, 3);
  assert.equal(model.queues.overdue.length, 1);
  assert.equal(model.queues.today.length, 1);
  assert.equal(model.queues.upcoming.length, 1);
  assert.equal(model.sources.find(source => source.id === 'unknown').count, 1);
});

test('location selection filters all child records and safely handles an empty cohort', () => {
  const selected = summarizeDemoVisuals(fixture, 'Siddharth Vihar');
  assert.deepEqual(Array.from(selected.leads, item => item.id), ['B']);
  assert.equal(selected.deals.length, 1);
  assert.equal(selected.activeTasks.length, 0);
  assert.equal(selected.upcomingVisits.length, 0);
  assert.equal(selected.pipelineValue, 0);
  const empty = summarizeDemoVisuals(fixture, 'Unknown location');
  assert.deepEqual(Array.from(empty.funnel, item => item.count), [0, 0, 0, 0, 0]);
  assert.equal(empty.sources.length, 0);
});

test('task buckets use IST midnight, ignore invalid timestamps and preserve legitimate zero amounts', () => {
  assert.equal(demoTaskQueue('2026-12-11T18:25:00Z', fixture.generatedAt), 'today');
  assert.equal(demoTaskQueue('2026-12-11T18:30:00Z', fixture.generatedAt), 'upcoming');
  assert.equal(demoTaskQueue('not-a-date', fixture.generatedAt), null);
  for (const value of [null, 'bad', -1, Infinity]) assert.equal(demoAmount(value), 0);
  assert.equal(demoAmount('0'), 0);
});

function service({ org = 'demo-org', denied = false, failure = false, oversize = false } = {}) {
  const queries = [];
  const exports = load('../../lib/demo/visual-dashboard-service.ts', name => {
    if (name === 'server-only') return {};
    if (name.includes('access-control')) return { requirePermissionAccess: async options => {
      assert.ok(options.allOf.includes('deals.view'));
      if (denied) throw Error('Denied');
      return { context: { organization: { id: org } } };
    } };
    if (name === './customer-demo') return { getCustomerDemoConfiguration: () => ({ organizationId: 'demo-org' }) };
    if (name.includes('supabase/server')) return { createClient: async () => ({ from(table) {
      const calls = []; queries.push({ table, calls });
      const query = { then(accept, reject) { return Promise.resolve({ data: oversize ? Array(501).fill({}) : [], error: failure ? { message: 'database failed' } : null }).then(accept, reject); } };
      for (const method of ['select', 'eq', 'is', 'order', 'limit']) query[method] = (...args) => { calls.push([method, ...args]); return query; };
      return query;
    } }) };
    throw Error(`Unexpected dependency: ${name}`);
  });
  return { load: exports.getDemoVisualDashboard, queries };
}

test('all five chart queries use signed-in tenant scope and errors never become empty success charts', async () => {
  const ok = service(); await ok.load(); assert.equal(ok.queries.length, 5);
  for (const { calls } of ok.queries) {
    assert.ok(calls.some(call => call[0] === 'eq' && call[1] === 'organization_id' && call[2] === 'demo-org'));
    assert.ok(calls.some(call => call[0] === 'limit' && call[1] === 501));
  }
  await assert.rejects(service({ failure: true }).load(), /could not be loaded/);
  await assert.rejects(service({ oversize: true }).load(), /500-record limit/);
});

test('wrong workspace and denied permissions prevent chart database access', async () => {
  for (const options of [{ org: 'other-tenant' }, { denied: true }]) {
    const target = service(options); await assert.rejects(target.load()); assert.equal(target.queries.length, 0);
  }
});
