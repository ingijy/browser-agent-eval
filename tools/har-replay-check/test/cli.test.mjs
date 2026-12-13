import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const invoke = (...args) => spawnSync(process.execPath, ['cli.mjs', ...args],
  { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding:'utf8' });
test('cart before and after adding a phase', () => {
  const before = invoke('examples/cart.har');
  const after = invoke('examples/cart-phased.har');
  assert.equal(before.status,1);
  assert.match(before.stdout,/after #3/);
  assert.equal(after.status,0);
  assert.match(after.stdout,/6 same/);
});
test('JSON covers multiple files and input errors take precedence', () => {
  const result = invoke('--json','examples/cart.har','SENSITIVE-PATH','examples/cart-phased.har');
  assert.equal(result.status,2);
  assert.equal(result.stdout.includes('SENSITIVE-PATH'),false);
  assert.equal(result.stderr,'');
  assert.deepEqual(JSON.parse(result.stdout).files.map(r=>r.exit),[1,2,0]);
});
test('help, missing input, bad flag and invalid JSON', () => {
  assert.equal(invoke('--help').status,0);
  assert.equal(invoke().status,2);
  assert.equal(invoke('--no-such-flag').status,2);
  assert.equal(invoke('cli.mjs').status,2);
});
