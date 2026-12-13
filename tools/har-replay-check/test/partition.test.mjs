import test from 'node:test';
import assert from 'node:assert/strict';
import { audit } from '../audit.mjs';
import { row, fixture } from './helpers.mjs';

// Brute force is intentionally independent of the interval algorithm.
function optimum(word) {
  let best = word.length;
  for (let mask = 0; mask < 2 ** (word.length - 1); mask++) {
    const phase = new Map();
    let cuts = 0, valid = true;
    for (const [i, token] of word.entries()) {
      if (i && (mask & (1 << (i - 1)))) { phase.clear(); cuts++; }
      const endpoint = token >> 1, response = token % 2;
      if (phase.has(endpoint) && phase.get(endpoint) !== response) { valid = false; break; }
      phase.set(endpoint, response);
    }
    if (valid) best = Math.min(best, cuts);
  }
  return best;
}
test('minimum cuts match exhaustive search for all 5,460 binary two-endpoint traces of lengths 1–6', () => {
  for (let n = 1; n <= 6; n++) {
    for (let code = 0; code < 4 ** n; code++) {
      const word = Array.from({length:n}, (_, i) => (code >> (2 * i)) & 3);
      const entries = word.map(x => row(String(x % 2), { path: String(x >> 1) }));
      const report = audit(fixture(...entries));
      assert.equal(report.plan?.cuts.length ?? 0, optimum(word), word.join(','));
      assert.deepEqual(report.plan?.remainingCompleted ?? [], []);
    }
  }
});
