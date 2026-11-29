import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { TextDecoder } from 'node:util';
import ts from 'typescript';
import { NextRequest, NextResponse } from 'next/server.js';

const fixture = new URL('../fixtures/kavyarpit-n8n/', import.meta.url);
const read = name => readFileSync(new URL(name, fixture), 'utf8');
const env = process.env;
assert.equal(env.GITHUB_ACTIONS, 'true');
assert.equal(env.API_URL, 'http://127.0.0.1:55321');
assert.equal(env.KR_QA_N8N_URL, 'http://127.0.0.1:5679/webhook/kavyarpit-consultation-staging-qa');
if (process.argv[2] === 'prepare') {
  const dir = process.argv[3];
  const workflow = JSON.parse(read('consultation-qa.json'));
  const rpc = workflow.nodes.find(node => node.name === 'Save staging enquiry');
  assert.equal(rpc.parameters.url, 'https://staging-project.invalid/rest/v1/rpc/ingest_lead_capture_intake');
  rpc.parameters.url = env.API_URL + '/rest/v1/rpc/ingest_lead_capture_intake';
  assert.ok(env.SERVICE_ROLE_KEY && env.KR_QA_WEBHOOK_KEY);
  const credentials = [
    { id: 'KRStageDbQA', name: 'KR staging database API', type: 'httpCustomAuth', data: {
      json: JSON.stringify({ headers: { apikey: env.SERVICE_ROLE_KEY, Authorization: 'Bearer ' + env.SERVICE_ROLE_KEY } })
    } },
    { id: 'KRStageHeaderQA', name: 'KR staging webhook key', type: 'httpHeaderAuth', data: {
      name: 'X-Kavyarpit-QA-Key', value: env.KR_QA_WEBHOOK_KEY
    } }
  ];
  writeFileSync(join(dir, 'workflow.json'), JSON.stringify(workflow));
  writeFileSync(join(dir, 'credentials.json'), JSON.stringify(credentials));
} else {
  assert.equal(process.argv[2], 'verify');
  const websiteEnv = { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'test/consultation-preview-n8n-qa', CI: 'true' };
  for (const name of ['KR_QA_RUN_ID', 'KR_QA_WEBHOOK_KEY', 'KR_QA_N8N_URL', 'KR_QA_DEDUPE_KEY']) websiteEnv[name] = env[name];
  function loadModule(file, imports) {
    const exports = {};
    const source = ts.transpileModule(read(file + '.fixture'), { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS
    } }).outputText;
    vm.runInNewContext(source, { exports, require(name) {
      assert.ok(Object.hasOwn(imports, name), 'Unexpected dependency ' + name);
      return imports[name];
    }, URL, fetch, AbortSignal, process: { env: websiteEnv } }, { filename: file });
    return exports;
  }
  const contract = loadModule('contract.ts', {});
  const adapter = loadModule('adapter.ts', { 'server-only': {}, 'node:crypto': crypto, '@/lib/consultation/contract': contract });
  const route = loadModule('route.ts', { 'next/server': { NextRequest, NextResponse }, 'node:util': { TextDecoder },
    '@/lib/project-discovery': { approvedIds: [] }, '@/lib/consultation/contract': contract, '@/server/consultation-adapter': adapter });
  const form = { name: 'Kavyarpit QA Buyer', phone: '9999000000', location: 'Wave City', project: 'undecided',
    budget: 'Help me decide', configuration: '3 BHK', timeline: 'Within 1 month', siteVisit: 'Yes', consent: true, website: '' };
  async function submit() {
    const origin = 'http://127.0.0.1:3000';
    const request = new NextRequest(origin + '/api/consultation', { method: 'POST',
      headers: { host: '127.0.0.1:3000', origin, 'content-type': 'application/json' }, body: JSON.stringify(form) });
    const response = await route.POST(request);
    const body = await response.json();
    assert.equal(response.status, 200, 'Unexpected consultation response: ' + JSON.stringify(body));
    assert.equal(body.ok, true);
    assert.equal(body.testReceipt.status, 'processed');
    return body.testReceipt;
  }
  const first = await submit();
  const repeat = await submit();
  assert.equal(first.duplicate, false);
  assert.equal(repeat.duplicate, true);
  assert.equal(first.lead_id, repeat.lead_id);
  assert.equal(first.intake_id, repeat.intake_id);
  const rows = execFileSync('psql', [env.DB_URL, '-XAt', '-v', 'ON_ERROR_STOP=1', '-v', 'lead_id=' + first.lead_id,
    '-v', 'intake_id=' + first.intake_id], { encoding: 'utf8', input: `
    select count(*) from public.leads where organization_id='1d6c4444-0000-4000-8000-000000000088';
    select count(*) from public.lead_capture_intake where route_key='kavyarpit-web';
    select count(*) from public.lead_capture_intake i join public.leads l on l.id=i.processed_lead_id
      where i.id=:'intake_id' and l.id=:'lead_id' and i.processing_status='processed'
      and i.route_key='kavyarpit-web' and l.organization_id='1d6c4444-0000-4000-8000-000000000088';
  ` }).trim();
  assert.equal(rows, '1\n1\n1');
  console.log('PASS consultation first / replay', JSON.stringify([first, repeat]));
  console.log('PASS database verification: one intake, one lead in the test tenant, both receipt IDs matched.');
}
