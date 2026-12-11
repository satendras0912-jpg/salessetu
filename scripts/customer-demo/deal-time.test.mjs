import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

const exports = {};
const source = readFileSync(new URL('../../lib/dealos/deal-service.ts', import.meta.url), 'utf8');
vm.runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports, require: () => ({ createClient() { throw Error('No database in date test'); } }), Date });
const { normalizeDealTimestamp } = exports;

test('deal wall times save the same IST instant across server timezones and midnight', () => {
  const original = process.env.TZ;
  try {
    for (const zone of ['UTC', 'Asia/Kolkata', 'America/New_York']) {
      process.env.TZ = zone;
      assert.equal(normalizeDealTimestamp('2026-12-12T16:00'), '2026-12-12T10:30:00.000Z', zone);
      assert.equal(normalizeDealTimestamp('2026-12-12T00:15'), '2026-12-11T18:45:00.000Z', zone);
      assert.equal(normalizeDealTimestamp('2026-12-12T16:00:12.345'), '2026-12-12T10:30:12.345Z', zone);
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

test('explicit offsets and ISO timestamps are not converted twice', () => {
  assert.equal(normalizeDealTimestamp('2026-12-12T16:00+05:30'), '2026-12-12T10:30:00.000Z');
  assert.equal(normalizeDealTimestamp('2026-12-12T10:30:00.000Z'), '2026-12-12T10:30:00.000Z');
  assert.equal(normalizeDealTimestamp('2026-12-12T05:30-05:00'), '2026-12-12T10:30:00.000Z');
});

test('invalid local dates do not silently move the appointment', () => {
  for (const value of ['', 'not-a-date', '2026-02-30T16:00', '2026-12-12T24:00', '2026-13-12T16:00']) {
    assert.equal(normalizeDealTimestamp(value), null, value);
  }
  assert.equal(normalizeDealTimestamp('2028-02-29T16:00'), '2028-02-29T10:30:00.000Z');
});
