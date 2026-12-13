// Run inside the browser-agent-eval checkout with Playwright installed.
// This constructs a hypothetical HTTP cart. The original site uses localStorage.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { verify as score } from '../../../src/verifier.js';
import { verify, phaseFixture, engineVersion } from '../study/engine.mjs';

const load = path => JSON.parse(readFileSync(new URL('../../../' + path, import.meta.url)));
const task = load('tasks/keyboard_001.json');
const products = load('data/products.json');
const result = name => load('examples/' + name + '/result.json');
const pass = result('llm_keyboard_001'), fail = result('constraint_fail');
const verdict = cart => score(task, cart, products).status;
for (const run of [pass, fail]) {
  assert.equal(run.task_id, task.task_id);
  assert.equal(verdict(run.final_cart), run.status);
}
function entry(cart) {
  return {
    request: { url: 'https://shop.example/api/cart', method: 'GET', headers: [] },
    response: { status: 200, headers: [], content: { mimeType: 'application/json', text: JSON.stringify(cart) } }
  };
}

const runs = [];
for (const [first, last] of [[pass, fail], [fail, pass]]) {
  const har = { log: { version: '1.2', entries: [first, last].map(r => entry(r.final_cart)) } };
  const replay = async input => {
    const judgments = [];
    const { report } = await verify(input, {}, task.task_id, (id, bytes) => {
      judgments[id - 1] = verdict(JSON.parse(bytes.toString('utf8')));
    });
    return { last: judgments.at(-1), report };
  };
  const before = await replay(har);
  assert.equal(before.last, first.status);
  assert.notEqual(before.last, last.status);
  assert.equal(before.report.results[1].kind, 'changed');
  const after = await replay(phaseFixture(har, before.report.plan));
  assert.equal(after.report.exit, 0);
  assert.equal(after.last, last.status);
  runs.push({ expected: last.status, replayed: before.last, phased: after.last });
}
console.log(JSON.stringify({ task:task.task_id, playwright:engineVersion,
  scenario:'simulated HTTP cart from two saved examples', runs }, null, 2));
