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

test('unknown HAR sizes with positive Content-Length identify a missing response, not a phase change', () => {
  const partial = row({ size: -1 }, { responseHeaders: [{ name:'cOnTeNt-Length', value:' 002 ' }] });
  partial.response.bodySize = -1;
  const complete = row('[]');
  for (const data of [fixture(partial), fixture(partial,complete), fixture(complete,partial)]) {
    const result = audit(data);
    assert.equal(result.exit,2);
    assert.ok(result.counts.omitted);
    assert.equal(result.counts.changed,undefined);
    assert.equal(result.plan,null);
  }
});
test('an unavailable partial response and positive wire size both require evidence', () => {
  const partial = row({}, { status:206, responseHeaders:[{name:'Content-Length',value:'32'}] });
  const noHeader = row({size:-1});
  noHeader.response.bodySize = 5;
  for (const item of [partial, noHeader]) assert.equal(audit(fixture(item)).exit,2);
});
test('bodyless responses, compressed empty payloads and unknown lengths do not imply a missing body', () => {
  const length = { name:'Content-Length', value:'12' };
  for (const opt of [{method:'HEAD'}, {method:'CONNECT'}, {status:101}, {status:204}, {status:205}, {status:304}]) {
    assert.equal(audit(fixture(row({size:-1},{...opt,responseHeaders:[length]}))).exit,0);
  }
  for (const other of [{name:'Transfer-Encoding',value:'chunked'}, {name:'Content-Encoding',value:'gzip'}]) {
    const event = row({size:-1},{responseHeaders:[length,other]});
    event.response.bodySize = 12;
    assert.equal(audit(fixture(event)).exit,0);
  }
  for (const value of ['0','-1','1e3','oops','0x10','12.5']) {
    assert.equal(audit(fixture(row({},{responseHeaders:[{name:'Content-Length',value}]}))).exit,0);
  }
  assert.equal(audit(fixture(row({text:''},{responseHeaders:[length]}))).exit,0);
  assert.equal(audit(fixture(row({}, {status:-1,responseHeaders:[length]}))).results[0].kind,'pending');
});
test('body evidence never overrides a sidecar or a valid embedded body', () => {
  const opt = { responseHeaders:[{name:'Content-Length',value:'25'}] };
  assert.equal(audit(fixture(row({_file:'hidden'},opt))).results[0].kind,'external');
  assert.equal(audit(fixture(row('some data',opt))).results[0].kind,'same');
});

test('two requests can depend on a single missing body', () => {
  const partial = row({size:-1},{responseHeaders:[{name:'content-length',value:'2'}]});
  const report = audit(fixture(partial, row('[]')));
  assert.deepEqual(report.results.map(r => r.missingAt), [[1],[1]]);
  assert.equal(report.counts.omitted,2);
  assert.equal(report.plan,null);
});

test('a fallback body estimate must respect transfer encoding and the decoded size', () => {
  for (const [name,value] of [['Content-Encoding','br'],['Transfer-Encoding','chunked']]) {
    const entry = row({size:3},{responseHeaders:[{name,value}]});
    assert.equal(audit(fixture(entry)).exit,2);
    entry.response.content.size = 0;
    entry.response.bodySize = 12;
    assert.equal(audit(fixture(entry)).exit,0);
  }
});

test('the CLI identifies the incomplete winner without echoing headers or payloads', async () => {
  const { mkdtemp, rm, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { spawnSync } = await import('node:child_process');
  const dir = await mkdtemp(join(tmpdir(), 'har-length-'));
  try {
    const file = join(dir,'data.har');
    const absent = row({size:-1},{responseHeaders:[{name:'Content-Length',value:'14053'}]});
    await writeFile(file, JSON.stringify(fixture(absent,row('private-body'))));
    const proc = spawnSync(process.execPath,[fileURLToPath(new URL('../cli.mjs',import.meta.url)),file],{encoding:'utf8'});
    assert.equal(proc.status,2);
    assert.match(proc.stdout,/#2 GET omitted.*missing bytes at #1/);
    assert.doesNotMatch(proc.stdout,/14053|private-body|fresh phase/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
