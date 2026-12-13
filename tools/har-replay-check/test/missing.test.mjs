import test from 'node:test';
import assert from 'node:assert/strict';
import { audit } from '../audit.mjs';
import { row, fixture } from './helpers.mjs';

test('a missing positive-size body never becomes an ordinary mismatch when rows are reversed', () => {
  const present = row('original'), absent = row({ size: 500 });
  for (const input of [fixture(present, absent), fixture(absent, present)]) {
    const r = audit(input);
    assert.equal(r.exit, 2);
    assert.equal(r.counts.changed ?? 0, 0);
    assert.ok(r.counts.omitted >= 1);
    assert.ok(r.results.every(m => !m.differences.includes('body')));
    assert.equal(r.plan, null);
  }
});
test('real zero-byte and explicit text bodies are still comparable', () => {
  const r = audit(fixture(row('old'), row({size:0}), row({text:'',size:20})));
  assert.equal(r.exit,1);
  assert.equal(r.counts.changed,2);
  assert.deepEqual(r.results[1].differences, ['body']);
});
test('unavailable form bytes do not justify a POST phase recommendation', () => {
  const form = value => ({ method:'POST', post:{ params:[{name:'item',value}] } });
  const data = fixture(row('before', form('1')), row('after', form('2')));
  const r = audit(data);
  assert.equal(r.exit,2);
  assert.equal(r.counts.omitted,2);
  assert.equal(r.plan,null);
  assert.ok(r.results.every(m => m.first === null && m.selected === null));
});
test('a positive request body size without recorded POST bytes cannot earn a clean result', () => {
  const record = row('ok',{method:'POST'});
  record.request.bodySize = 45;
  const r = audit(fixture(record, row('other',{method:'POST',post:'data'})));
  assert.equal(r.exit,2);
  assert.equal(r.results[0].kind, 'omitted');
  assert.equal(r.results[1].kind, 'changed');
});
test('a POST probe with explicit zero bytes stays distinct from an unavailable payload', () => {
  const record = row('ok',{method:'POST',post:{text:'',params:[{name:'duplicate',value:'x'}]}});
  record.request.bodySize = 20;
  const r = audit(fixture(record, row('other',{method:'POST',post:'data'})));
  assert.equal(r.exit,0);
  assert.equal(r.results[0].kind, 'same');
});
test('a redirect to an incomplete body reports missing evidence, even for a competing response', () => {
  const a = row('',{status:302,location:'/dest'});
  const b = row({size:300},{path:'dest'});
  const r = audit(fixture(a,row('unexpected'),b));
  assert.equal(r.results[1].kind,'omitted');
  assert.equal(r.exit,2);
});

test('CLI emits the same incomplete-evidence exit code in either file order', async () => {
  const { mkdtemp, rm, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { spawnSync } = await import('node:child_process');
  const dir = await mkdtemp(join(tmpdir(), 'har-missing-'));
  try {
    const hidden = 'sensitive-fixture-sentinel';
    const inputs = [row(hidden), row({ size: 400 })];
    const file = join(dir, 'case.har');
    for (const rows of [inputs, inputs.slice().reverse()]) {
      await writeFile(file, JSON.stringify(fixture(...rows)));
      const result = spawnSync(process.execPath,
        [fileURLToPath(new URL('../cli.mjs', import.meta.url)), '--json', file], { encoding:'utf8' });
      assert.equal(result.status, 2);
      assert.equal(JSON.parse(result.stdout).files[0].counts.changed, undefined);
      assert.ok(!result.stdout.includes(hidden));
    }
  } finally { await rm(dir, { recursive:true, force:true }); }
});
