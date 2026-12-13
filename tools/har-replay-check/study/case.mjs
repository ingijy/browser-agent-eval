// Reproduce fixture 40 without fetching the other 70 files. Never contact
// endpoints inside a fixture or print raw values from the response body.
import { verify, engineVersion, phaseFixture } from './engine.mjs';
import { load, manifest } from './inputs.mjs';
import assert from 'node:assert/strict';
const har = await load(manifest.find(v => v.id === 40));
const entries = har.log.entries;
const name = 'x-playwright-checkpoint';
const keys = [4,19].map(id => {
  const r = entries[id-1].request;
  return [r.method,r.url,r.headers.map(h => [h.name.toLowerCase(),h.value]).sort()];
});
assert.ok(JSON.stringify(keys[0]) === JSON.stringify(keys[1]), 'The two GET probes must be indistinguishable.');
const history = id => JSON.parse(entries[id-1].response.content.text).revisions;
const left = history(4), right = history(19);
assert.ok(left.some((r,i) => r.revision !== right[i]?.revision && r.status.current !== right[i]?.status?.current),
  'The two bodies must differ in revision and current status.');

async function run(data, options) {
  const {report,checked} = await verify(data, options, 'fixture 40');
  return { checked, request19Selected:report.results[18].selected,
    changed:report.results.filter(r=>r.kind === 'changed').map(r=>r.id),
    pending:report.results.filter(r=>r.kind === 'pending').map(r=>r.id) };
}
const recorded = await run(har, {});
const last = await run(har, { lastHeader:name });
const withCut = phaseFixture(har, { cuts: [{ after:18 }] });
const lastWithCut = await run(withCut, { lastHeader:name });
assert.deepEqual(lastWithCut.changed,[]);
assert.deepEqual(lastWithCut.pending,[]);
// Illustrate why a blanket rewrite is risky. Advance a single tag before each
// group of save requests, including the three unfinished requests at the end.
const altered = structuredClone(har);
altered.log.entries.forEach(({ request }, i) => {
  request.headers = request.headers.filter(h => h.name.toLowerCase() !== name);
  const phase = [16,22,28].filter(n => i+1 >= n).length;
  request.headers.push({name,value:String(phase)});
});
const naive = await run(altered, {});
assert.deepEqual(recorded.changed,[19,22,25,28]);
assert.equal(recorded.request19Selected,4);
assert.deepEqual(last.changed,[19]);
assert.deepEqual(naive.changed,[]);
assert.deepEqual(naive.pending,[31,32,33]);
console.log(JSON.stringify({ fixture:40, playwright:engineVersion, revisionAndStatusDiffer:true,
  recorded, lastIncomingCheckpoint:last, lastWithCutAfter18:lastWithCut, simulatedBlanketRewrite:naive }, null, 2));
