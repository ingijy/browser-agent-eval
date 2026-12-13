import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, parseHar, InputError } from '../audit.mjs';
import { fixture, header, row } from './helpers.mjs';
const run = (...entries) => audit(fixture(...entries));
const kinds = (...entries) => run(...entries).results.map(r => r.kind);
const h = v => header('X-Phase', v);
const post = data => ({ method: 'POST', post: data });
const multipart = (boundary, body = 'image') => ({
  ...post('--' + boundary + '\r\n' + body + '\r\n--' + boundary + '--'),
  headers: [header('Content-Type', 'multipart/form-data; boundary=' + boundary)]
});

test('status and response bytes differ after a successful retry', () => {
  const result = run(row('', { status: 503 }), row('ok'));
  assert.deepEqual(result.results[1].differences, ['status', 'body']);
  assert.equal(result.results[1].first, 1);
  assert.equal(result.exit, 1);
});
test('later candidate wins when it has more matching header fields', () => {
  const result = run(row('first'), row('second', { headers: [h('2')] }));
  assert.deepEqual(result.results.map(r => r.first), [1, 2]);
  assert.equal(result.exit, 0);
});
test('duplicate URL alone and different connection metadata are harmless', () => {
  const a = row('same');
  const b = row('same', { responseHeaders: [header('Date', 'next')] });
  assert.deepEqual(kinds(a, b), ['same', 'equivalent']);
  assert.equal(run(a, b).plan, null);
});
test('URL components are literal, including the order of query parameters', () => {
  const entries = ['a?x=1&b=2', 'a?b=2&x=1', 'a/', 'A/'].map((path, i) => row(String(i), { path }));
  assert.deepEqual(kinds(...entries), Array(4).fill('same'));
});
test('method is exact', () => {
  assert.deepEqual(kinds(row('a'), row('b', { method: 'get' }), row('c', { method: 'HEAD' })), ['same','same','same']);
});
test('POST compares bytes without JSON normalization', () => {
  assert.deepEqual(kinds(row('a', post('{"x":0}')), row('b', post('{ "x": 0 }'))), ['same','same']);
});
test('missing POST object on either side acts like a wildcard', () => {
  const a = row('a', post(undefined)), b = row('b', post('x'));
  assert.equal(run(a,b).results[1].first, 1);
  assert.equal(run(b,a).results[1].first, 1);
});
test('recorded empty POST buffer is present and compared', () => {
  assert.equal(run(row('a', post('')), row('b', post('x'))).exit, 0);
});
test('PATCH request data alone cannot distinguish responses', () => {
  assert.deepEqual(kinds(row('a', { method: 'PATCH', post: '1' }),
    row('b', { method: 'PATCH', post: '2' })), ['same','changed']);
});
test('multipart matches when only boundaries differ', () => {
  const result = run(row('a', multipart('aa1')), row('b', multipart('bb2')), row('c', multipart('cc3', 'new')));
  assert.deepEqual(result.results.map(r => r.eligible), [2, 2, 1]);
  assert.equal(result.results[1].first, 2);
});
test('case insensitive header names and exact values', () => {
  const a = row('a', { headers: [h('a')] });
  const b = row('b', { headers: [header('x-phase','a')] });
  const c = row('c', { headers: [h('A')] });
  assert.deepEqual(kinds(a,b,c), ['same', 'changed', 'same']);
});
test('duplicate candidate headers can win a tie, even with multiple values on the probe', () => {
  const f = fixture(row('a', { headers: [h('0'), h('0')] }), row('b', { headers: [h('0'), h('1')] }));
  const before = structuredClone(f);
  assert.equal(audit(f).results[1].ties, 2);
  const scenario = audit(f, { lastHeader: 'x-phase' });
  assert.deepEqual(scenario.results.map(r => r.first), [1, 2]);
  assert.equal(scenario.modifiedProbes, 2);
  assert.deepEqual(f, before);
});
test('base64 text and UTF-8 compare by bytes', () => {
  const b = { text: Buffer.from('购物').toString('base64'), encoding: 'base64' };
  assert.deepEqual(kinds(row('购物'), row(b)), ['same', 'equivalent']);
});
test('arbitrary bytes remain distinct even if decoded text would match', () => {
  const bytes = text => ({ text, encoding: 'base64' });
  assert.deepEqual(kinds(row(bytes('/w==')), row(bytes('/g=='))), ['same','changed']);
});
test('external response or POST bytes never count as a pass', () => {
  for (const key of ['_file', '_sha1']) {
    const ref = { [key]: 'not-to-be-read' };
    assert.equal(run(row(ref)).exit, 2);
    assert.equal(run(row('a',post(ref)),row('b',post('test'))).exit, 2);
  }
});
test('positive size with absent text is not silently accepted', () => {
  assert.equal(run(row({size: 9})).exit, 2);
  assert.equal(run(row({size: 9}, {method:'HEAD'})).exit, 0);
});
test('selected stalled response differs from an unfinished source bypassed by an earlier 200', () => {
  assert.deepEqual(kinds(row('', { status: -1 }), row('ok')), ['pending','pending']);
  assert.deepEqual(kinds(row('ok'), row('', { status: -1 })), ['same','incomplete']);
  assert.equal(run(row('ok'), row('', { status: -1 })).plan, null);
});
test('relative redirect including POST to GET conversion', () => {
  for (const status of [301,302,303]) {
    const res = run(row('', { ...post('x'), path: 'a/start', status, location: '../done' }),
      row('ok', { path: 'done' }));
    assert.equal(res.results[0].selected, 2);
    assert.equal(res.results[0].kind, 'redirect');
  }
});
test('307 and 308 preserve POST, 303 preserves HEAD', () => {
  for (const [status, method] of [[307, 'POST'],[308, 'POST'],[303,'HEAD']]) {
    const res = run(row('', { method, status, location: '/b' }), row('b', { path: 'b', method }));
    assert.equal(res.results[0].kind, 'redirect');
  }
});
test('missing target, invalid Location and redirect cycle are distinct', () => {
  const go = location => row('', { status: 302, location });
  assert.deepEqual(kinds(go('/b')), ['missing']);
  assert.deepEqual(kinds(go('http://[')), ['bad-location']);
  assert.deepEqual(kinds(go('/b'), row('', { path:'b', status:301, location:'/a' })), ['cycle','cycle']);
});
test('same redirect status with a different destination is material', () => {
  const to = location => row('', { status: 302, location });
  const r = run(to('/b'), to('/c'), row('b',{path:'b'}),row('c',{path:'c'}));
  assert.deepEqual(r.results[1].differences, ['location']);
});
test('no reflected strings in JSON or parse errors', () => {
  const secret = 'DO-NOT-PRINT';
  const res = run(row(secret, { path: secret, headers: [h(secret)], method: secret }));
  assert.equal(JSON.stringify(res).includes(secret), false);
  assert.throws(() => parseHar('{' + secret), e => e instanceof InputError && !e.message.includes(secret));
  assert.equal(audit(parseHar('\uFEFF' + JSON.stringify(fixture(row('ok'))))).exit, 0);
});
test('invalid and empty data fail visibly', () => {
  for (const bad of [null, {}, fixture(), fixture(null), fixture(row({text:42})),
    fixture(row({encoding:'base64',text:'@@'})), fixture(row('x',{status:0})),
    fixture(row('x',{headers:[{}]}))]) assert.throws(() => audit(bad), InputError);
  assert.throws(() => audit(fixture(row('a')), { lastHeader:'x bad' }), InputError);
});
test('one cut can separate several pairs', () => {
  const r = run(row('before'), row('old',{path:'b'}), row('after'), row('new',{path:'b'}));
  assert.deepEqual(r.plan, { cuts:[{after:2,witness:[1,3]}], remainingCompleted:[], pendingAfter:0 });
});
test('later duplicate header overweights an earlier match and leaves an explicit residual', () => {
  const r = run(row('a',{headers:[h('0'),h('0')]}),row('b',{headers:[h('0'),h('0')]}),
    row('c',{headers:[h('0'),h('1')]}));
  assert.deepEqual(r.plan.remainingCompleted, [3]);
});
test('phase name cannot collide with an existing fixture header', () => {
  const headers = [header('X-Replay-Check-Phase','1')];
  assert.deepEqual(run(row('a',{headers}), row('b',{headers})).plan.remainingCompleted, []);
});
