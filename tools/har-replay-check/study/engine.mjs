// Test-only adapter. Production use of the analyzer never loads Playwright.
import { createRequire } from 'node:module';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { audit } from '../audit.mjs';

const require = createRequire(import.meta.url);
const pw = require('playwright');
export const engineVersion = require('playwright/package.json').version;
const engine = pw._connection.localUtils(); // internal, version-specific protocol

function bytes(content) {
  if (!content) return undefined;
  if (content._file || content._sha1) throw new Error('External data is out of scope.');
  return Buffer.from(content.text ?? '', content.encoding === 'base64' ? 'base64' : 'utf8');
}

// Check the actual terminal row even when two responses have identical payloads.
// The extra *response* header is never part of request scoring or redirection.
export async function verify(har, options = {}, label = 'fixture', onFulfilled) {
  const original = audit(har, options);
  const entries = har.log.entries;
  if (entries.some(e => [e.request.postData, e.response.content].some(c => c && ('_file' in c || '_sha1' in c))))
    return { report: original, checked: 0, skipped: entries.length };
  const marked = structuredClone(har);
  const marker = 'x-local-fixture-ordinal';
  marked.log.entries.forEach((e, i) => {
    assert.ok(!e.response.headers.some(h => h.name.toLowerCase() === marker));
    e.response.headers.push({ name: marker, value: String(i + 1) });
  });
  const dir = await mkdtemp(join(tmpdir(), 'har-check-'));
  let harId, omitted = 0;
  try {
    const file = join(dir, 'input.har');
    await writeFile(file, JSON.stringify(marked), { mode: 0o600 });
    ({ harId } = await engine.harOpen({ file }));
    assert.ok(harId, 'Playwright could not open fixture');
    for (const prediction of original.results) {
      const { id, kind, selected } = prediction;
      // A missing payload cannot verify equality, even if the engine serves zero bytes.
      if (kind === 'omitted') { omitted++; continue; }
      const q = entries[id - 1].request;
      let headers = q.headers;
      if (options.lastHeader) {
        const name = options.lastHeader.toLowerCase();
        const last = headers.filter(h => h.name.toLowerCase() === name).at(-1);
        headers = headers.filter(h => h === last || h.name.toLowerCase() !== name);
      }
      const actual = await engine.harLookup({
        harId, method: q.method, url: q.url, headers, postData: bytes(q.postData),
        isNavigationRequest: false
      });
      const tag = label + ' #' + id;
      if (kind === 'missing') assert.equal(actual.action, 'noentry', tag);
      else if (kind === 'cycle' || kind === 'bad-location') assert.equal(actual.action, 'error', tag);
      else {
        assert.equal(actual.action, 'fulfill', tag);
        const chosen = actual.headers.find(h => h.name.toLowerCase() === marker);
        assert.equal(Number(chosen?.value), selected, tag + ' terminal index');
        assert.equal(actual.status, prediction.status, tag + ' status');
        assert.ok(actual.body.equals(bytes(entries[selected - 1].response.content)), tag + ' response bytes');
        onFulfilled?.(id, actual.body);
        // For completed direct responses, compare against the source bytes independently.
        const src = entries[id - 1].response;
        if (prediction.first === selected && actual.status >= 100 && src.status >= 100 &&
            ![301,302,303,307,308].includes(src.status)) {
          const changed = actual.status !== src.status || !actual.body.equals(bytes(src.content));
          assert.equal(kind === 'changed', changed, tag + ' difference classification');
        }
      }
    }
  } finally {
    try { if (harId) await engine.harClose({ harId }); }
    finally { await rm(dir, { force: true, recursive: true }); }
  }
  return { report: original, checked: entries.length - omitted, skipped: 0, omitted };
}

// Independent implementation of the planned phase marker, applied in memory.
export function phaseFixture(har, plan) {
  const out = structuredClone(har);
  let phase = 0;
  for (const [i, row] of out.log.entries.entries()) {
    if (plan.cuts.some(c => c.after === i)) phase++;
    const name = 'x-study-phase-marker';
    assert.ok(!row.request.headers.some(h => h.name.toLowerCase() === name));
    row.request.headers.push({ name, value: String(phase) });
  }
  return out;
}
