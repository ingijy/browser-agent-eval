// Only the optional differential check uses Playwright. No browser download.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { verify, phaseFixture, engineVersion } from './engine.mjs';
import { row, fixture, header } from '../test/helpers.mjs';

const seed = 710634;
let state = seed;
function choose(values) {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0;
  return values[Math.floor(state * values.length / (2 ** 32))];
}
const genHeader = () => header(choose(['x-step','X-step','x-run']), choose(['a','b','B']));
const bin = { text: '/wA=', encoding: 'base64' };
const variants = ['a','b','A','a?x=1','a?x=2'];
const builders = [];
for (let k = 0; k < 80; k++) {
  const data = [];
  for (let i = 0; i < 24; i++) {
    const h = genHeader();
    const opts = {
      path: choose(variants), method: choose(['POST','GET','PATCH','GET']),
      post: choose(['body','BODY',undefined,'',bin]),
      status: choose([200,200,200,201,404,503,-1]),
      headers: choose([[],[h],[h, h],[h,genHeader()]])
    };
    data.push(row(choose(['ok','新','',bin]), opts));
  }
  builders.push(fixture(...data));
}
const multipart = (b, value) => row(value, { method:'POST', path:'file', post:'--'+b+'\r\npart\r\n--'+b+'--',
  headers: [header('Content-Type','multipart/form-data; boundary='+b)] });
builders.push(fixture(multipart('1A','ok'), multipart('2B','other'),
  row('', { path:'a', location:'/b', status:302 }),
  row('', { path:'b', location:'/a', status:301 }),
  row('', { path:'c', location:'/missing', status:307 }),
  row('', { path:'d', location:'http://[', status:303 })));
for (const status of [301,302,303,307,308]) {
  for (const method of ['GET','POST','PATCH','HEAD']) {
    const target = (status === 303 && !['GET','HEAD'].includes(method)) ||
      ((status === 301 || status === 302) && method === 'POST') ? 'GET' : method;
    builders.push(fixture(row('', { method, status, location:'./dest', post:'abc' }),
      row('result', { path:'dest', method:target, post:'abc' })));
  }
}
let checked = 0, phaseChecks = 0;
for (const [i, data] of builders.entries()) {
  const { report, checked: n } = await verify(data, {}, 'generated ' + i);
  assert.equal(n, data.log.entries.length, 'all synthetic bodies must be checked');
  checked += n;
  if (report.plan) {
    const after = await verify(phaseFixture(data, report.plan), {}, 'phased ' + i);
    assert.equal(after.checked, data.log.entries.length);
    phaseChecks += after.checked;
    assert.deepEqual(after.report.results.filter(r => r.recorded !== -1 &&
      !['same','equivalent','redirect'].includes(r.kind)).map(r => r.id), report.plan.remainingCompleted);
  }
}
const demo = {};
for (const name of ['cart','cart-phased']) {
  const har = JSON.parse(readFileSync(new URL('../examples/' + name + '.har', import.meta.url)));
  const { report } = await verify(har);
  demo[name] = report.results.map(r => r.selected);
}
assert.deepEqual(demo.cart,[1,2,3,1,2,3]);
assert.deepEqual(demo['cart-phased'],[1,2,3,4,5,6]);
console.log(JSON.stringify({ node: process.version, playwright:engineVersion, seed,
  syntheticFixtures: builders.length, checked, phaseChecks, demo }, null, 2));
