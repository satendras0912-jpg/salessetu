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
const { summarizeSalesVisuals, salesTaskQueue, salesAmount, canViewSalesDashboard } = load('../../lib/analytics/sales-dashboard-model.ts');
const lead = (id, location, qualified = true) => ({ id, full_name: `Demo ${id}`, preferred_location: location, qualification_status: qualified ? 'qualified' : 'pending', lead_temperature: 'hot', assigned_to: null, lead_source_id: id === 'C' ? null : 'web' });
const deal = (id, lead_id, status, value, probability) => ({ id, lead_id, status, quoted_price_snapshot: value, agreed_price: null, booking_probability: probability, currency_code: "INR" });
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
  const model = summarizeSalesVisuals(fixture);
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
  const selected = summarizeSalesVisuals(fixture, 'Siddharth Vihar');
  assert.deepEqual(Array.from(selected.leads, item => item.id), ['B']);
  assert.equal(selected.deals.length, 1);
  assert.equal(selected.activeTasks.length, 0);
  assert.equal(selected.upcomingVisits.length, 0);
  assert.equal(selected.pipelineValue, 0);
  const empty = summarizeSalesVisuals(fixture, 'Unknown location');
  assert.deepEqual(Array.from(empty.funnel, item => item.count), [0, 0, 0, 0, 0]);
  assert.equal(empty.sources.length, 0);
});

test('task buckets use IST midnight, ignore invalid timestamps and preserve legitimate zero amounts', () => {
  assert.equal(salesTaskQueue('2026-12-11T18:25:00Z', fixture.generatedAt), 'today');
  assert.equal(salesTaskQueue('2026-12-11T18:30:00Z', fixture.generatedAt), 'upcoming');
  assert.equal(salesTaskQueue('not-a-date', fixture.generatedAt), null);
  for (const value of [null, 'bad', -1, Infinity]) assert.equal(salesAmount(value), 0);
  assert.equal(salesAmount('0'), 0);
});

test('production qualification includes AI and approved decisions; foreign currencies are not summed as INR', () => {
  const data = { ...fixture,
    leads: [{ ...lead('A', 'Wave City', false), ai_qualified: true }, { ...lead('B', 'Siddharth Vihar', false), qualification_status: 'approved' }],
    deals: [deal('INR', 'A', 'open', 10000000, 75), { ...deal('USD', 'B', 'open', 1000000, 100), currency_code: 'USD' }],
  };
  const model = summarizeSalesVisuals(data);
  assert.equal(model.stageIds.qualified.size, 2);
  assert.equal(model.pipelineValue, 10000000);
  assert.equal(model.weightedValue, 7500000);
  assert.equal(model.openDeals.length, 2);
});

test('only owners or existing complete view permissions enable the sales overview', () => {
  const codes = ['dashboard.view', 'leads.view', 'followups.view', 'site_visits.view', 'deals.view'];
  assert.equal(canViewSalesDashboard(codes, false), true);
  assert.equal(canViewSalesDashboard(codes.slice(0, -1), false), false);
  assert.equal(canViewSalesDashboard([], true), true);
});

const geo = load('../../lib/geo/geo-tag-contract.ts');
function service({ organizationId = 'active-org', denied = false, failTable = '', count = 0 } = {}) {
  const queries = [];
  const exports = load('../../lib/analytics/sales-dashboard-service.ts', name => {
    if (name.endsWith('reporting-scope')) return load('../../lib/analytics/reporting-scope.ts');
    if (name === 'server-only') return {};
    if (name.includes('access-control')) return { requirePermissionAccess: async options => {
      assert.deepEqual(Array.from(options.allOf), ['dashboard.view', 'leads.view', 'followups.view', 'site_visits.view', 'deals.view']);
      if (denied) throw Error('Denied');
      return { context: { organization: organizationId ? { id: organizationId } : null } };
    } };
    if (name.includes('geo-tag-contract')) return geo;
    if (name === './sales-dashboard-model') return load('../../lib/analytics/sales-dashboard-model.ts');
    if (name.includes('supabase/server')) return { createClient: async () => ({ from(table) {
      const calls = []; queries.push({ table, calls });
      const query = {};
      for (const method of ['select', 'eq', 'is', 'neq', 'order']) query[method] = (...args) => { calls.push([method, ...args]); return query; };
      query.range = async (from, to) => {
        calls.push(['range', from, to]);
        const total = table === 'leads' ? count : 0;
        return { error: table === failTable ? { message: 'private database failure' } : null, count: total,
          data: Array.from({ length: Math.max(0, Math.min(to + 1, total) - from) }, (_, index) => ({
            id: `lead-${from + index}`, full_name: null, first_name: 'Buyer', last_name: String(from + index),
            geo_tag: null, preferred_location: 'wave city', preferred_city: 'Ghaziabad',
          })),
        };
      };
      return query;
    } }) };
    throw Error(`Unexpected dependency: ${name}`);
  });
  return { load: exports.getSalesDashboardSnapshot, queries };
}

test('production loader pages past 500 rows and scopes every page to the active tenant under signed-in RLS', async () => {
  const target = service({ count: 701 });
  const result = await target.load();
  assert.equal(result.status, 'ready');
  assert.equal(result.data.leads.length, 701);
  assert.equal(result.data.leads[700].full_name, 'Buyer 700');
  assert.equal(result.data.leads[700].preferred_location, 'Wave City');
  assert.equal(target.queries.filter(q => q.table === 'leads').length, 2);
  for (const { table, calls } of target.queries) {
    assert.ok(calls.some(call => call[0] === 'eq' && call[1] === 'organization_id' && call[2] === 'active-org'));
    if (table !== 'lead_sources') assert.ok(calls.some(call => call[0] === 'is' && call[1] === 'deleted_at' && call[2] === null));
    if (table === 'leads') assert.ok(calls.some(call => call[0] === 'neq' && call[1] === 'lead_status' && call[2] === 'archived'));
  }
});

test('a failed or oversized snapshot yields a visible fallback, never incomplete zero charts', async () => {
  assert.equal((await service({ failTable: 'deals' }).load()).status, 'unavailable');
  assert.equal((await service({ count: 5001 }).load()).status, 'limited');
  const exact = await service({ count: 5000 }).load();
  assert.equal(exact.status, 'ready');
  assert.equal(exact.data.leads.length, 5000);
});

test('permission denial or missing active membership prevents every database call', async () => {
  for (const options of [{ denied: true }, { organizationId: null }]) {
    const target = service(options);
    await assert.rejects(target.load());
    assert.equal(target.queries.length, 0);
  }
});


test('attention lists honour location, omit closed records and prioritize hot buyers', () => {
  const leads = ['old','new','hot','lost','elsewhere'].map((id,i) => ({
    ...lead(id, i===4?'Delhi':'Noida'), created_at:new Date(i*10000).toISOString(),
    lead_status: i===3?'lost':'new', lead_temperature:i===2?'hot':'warm',
    first_contacted_at:i===0?fixture.generatedAt:null, assigned_to:i===1?'rep':null
  }));
  const { attention } = summarizeSalesVisuals({...fixture,leads}, 'Noida');
  assert.deepEqual(Array.from(attention.unassigned,x=>x.id),['hot','old']);
  assert.deepEqual(Array.from(attention.contact,x=>x.id),['hot','new']);
});

test('KR groups by normalized source, leaves unknown traffic uncredited, isolates test tasks and never sends raw campaign metadata', async () => {
  const rules = load('../../lib/analytics/reporting-scope.ts');
  const kr = rules.KR_WORKSPACE;
  assert.equal(rules.krSourceLabel('  Google   Ads ', 'CRM', null), 'Google Ads');
  assert.equal(rules.krSourceLabel(' ', 'Referral', 'kavyarpit-web'), 'Referral');
  assert.equal(rules.krSourceLabel(null, null, 'other'), 'Unattributed');
  const captured = [];
  const client = {from(table) {
    const q = new Proxy({}, {get: (_,key) => (...args) => {
      captured.push([table,key,...args]);
      if(key !== 'range') return q;
      const rows = {
        leads: [{id:'A',capture_route:'kavyarpit-web',utm_source:null},{id:'B',capture_route:'kavyarpit-web'}],
        follow_up_tasks: [{id:'1',lead_id:'A'},{id:'2',lead_id:'QA'}],
        deals: [{id:'3',lead_id:'QA',status:'won'}]
      };
      return {data:rows[table]??[], count:(rows[table]??[]).length};
    }});
    return q;
  }};
  const api=load('../../lib/analytics/sales-dashboard-service.ts', name => {
    if (name.endsWith('reporting-scope')) return rules;
    if (name.includes('access-control')) return {requirePermissionAccess:async()=>({context:{organization:{id:kr}}})};
    if (name.includes('geo-tag-contract')) return geo;
    if (name.includes('supabase/server')) return {createClient:async()=>client};
    return {};
  });
  const {data} = await api.getSalesDashboardSnapshot();
  assert.ok(captured.some(([t,m,a])=>t==='leads' && m==='or' && a===rules.SALES_ROWS));
  assert.equal(data.tasks.length,1);
  assert.equal(data.deals.length,0);
  assert.equal('capture_route' in data.leads[0],false);
  const model=summarizeSalesVisuals(data);
  assert.equal(model.sources[0].count,2);
  assert.equal(model.sources[0].label,'Website · channel unknown');
  const outside=service({count:2});
  await outside.load();
  assert.equal(outside.queries.some(q=>q.calls.some(([m])=>m==='or')),false);
});
