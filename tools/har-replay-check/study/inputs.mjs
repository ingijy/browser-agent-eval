// Usage: node study/verify.mjs --fetch   OR   node study/case.mjs --cache DIR
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';

export const manifest = JSON.parse(await readFile(new URL('fixtures.json', import.meta.url)));
const { values } = parseArgs({ options: { cache: { type: 'string' }, fetch: { type: 'boolean' } } });
if (!values.cache && !values.fetch) throw new Error('Supply --cache DIR for local files, or --fetch to download pinned data.');
const cache = resolve(values.cache ?? '.study-cache');
if (values.fetch) await mkdir(cache, { recursive: true });
export async function load(item) {
  const { id, repo, ref, path, sha256 } = item;
  assert.ok(Number.isSafeInteger(id) && id > 0 && /^[0-9a-f]{40}$/.test(ref));
  const file = join(cache, id + '.har');
  let data;
  try { data = await readFile(file); }
  catch (e) {
    if (e.code !== 'ENOENT' || !values.fetch) throw e;
    const url = 'https://raw.githubusercontent.com/' + repo + '/' + ref + '/' +
      path.split('/').map(encodeURIComponent).join('/');
    const res = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'error' });
    if (!res.ok) throw new Error('Download failed at #' + id + ' (' + res.status + ')');
    data = Buffer.from(await res.arrayBuffer());
    assert.equal(createHash('sha256').update(data).digest('hex'), sha256);
    await writeFile(file, data, { flag: 'wx', mode: 0o600 });
  }
  assert.equal(createHash('sha256').update(data).digest('hex'), sha256, 'Fixture #' + id);
  return JSON.parse(data);
}
