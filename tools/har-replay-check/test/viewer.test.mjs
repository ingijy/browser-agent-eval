// Exercise the generated JS with a minimal DOM double. No rendering claims.
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { row, fixture } from './helpers.mjs';
import { build } from '../viewer/render.mjs';

class Node {
  constructor() { this.children = []; }
  append(...children) { this.children.push(...children); }
  replaceChildren() { this.children = []; }
  setAttribute(k, v) { this[k] = v; }
}
function launch() {
  const html = build();
  const nodes = Object.fromEntries([...html.matchAll(/ id="([a-z0-9]+)"/g)].map(m => [m[1],new Node()]));
  nodes.filter.options = [new Node(), new Node(), new Node()];
  const document = { documentElement:{}, getElementById:id=>nodes[id], createElement:()=>new Node() };
  const code = html.match(/<script>([\s\S]*)<\/script>/)[1];
  const context = { document, TextEncoder, TextDecoder, atob, URL, Blob, navigator: { language:'en' } };
  runInNewContext(code, context);
  return { nodes, load: data => runInNewContext('readInput', context)(new Blob([data])) };
}

test('viewer builds offline, shows both examples and switches language', () => {
  assert.doesNotMatch(build(), /<script\s+src|<link\s+[^>]*href|\bfetch\(/i);
  const { nodes:n } = launch();
  assert.equal(n.n1.textContent, 3);
  n.filter.value = 'changed'; n.filter.onchange();
  assert.equal(n.rows.children.length, 3);
  n.after.onclick();
  assert.equal(n.n1.textContent, 0);
  n.lang.onclick();
  assert.match(n.hint.textContent, /阶段/);
  n.before.onclick();
  assert.equal(n.n1.textContent, 3);
});
test('viewer pagination, input errors and local-file privacy', async () => {
  const { nodes:n, load } = launch();
  const secret = 'secret-test-label';
  const data = fixture(...Array.from({length:42}, (_,i) => row(secret,{path:secret+i})));
  await load(JSON.stringify(data));
  assert.equal(n.rows.children.length,40);
  assert.equal(JSON.stringify(n).includes(secret),false);
  n.next.onclick(); assert.equal(n.rows.children.length,2);
  n.prev.onclick(); assert.equal(n.rows.children.length,40);
  await load('invalid ' + secret);
  assert.equal(n.error.hidden,false);
  assert.equal(n.n0.textContent,42);
  assert.equal(JSON.stringify(n).includes(secret),false);
});

test('report affected lookups separately from the number of missing recordings', async () => {
  const { nodes:n,load } = launch();
  const absent = row({size:-1},{responseHeaders:[{name:'content-length',value:'2'}]});
  await load(JSON.stringify(fixture(absent, row('[]'))));
  assert.match(n.hint.textContent,/1 missing body.*2 affected lookups/);
  n.lang.onclick();
  assert.match(n.hint.textContent,/1 条记录缺少正文，影响 2 次匹配/);
});
