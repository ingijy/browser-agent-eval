// Copyright (c) 2026 HAR Replay Check contributors. MIT.
// Shared by the CLI and the offline viewer. No network or file I/O.
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const METHODS = new Set(['GET', 'POST', 'HEAD', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'CONNECT', 'TRACE']);
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { ignoreBOM: true });
const pair = h => h.name.toLowerCase() + ':' + h.value;
const header = (headers, name) => headers.find(h => h.name.toLowerCase() === name)?.value;
const identical = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// Deliberately omit raw input, including JSON parser excerpts, from errors.
export class InputError extends Error {}
function validate(ok, message) {
  if (!ok) throw new InputError(message);
}
export function parseHar(text) {
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw new InputError('Expected a plain JSON HAR. Unzip archives first.'); }
}

function validHeaders(headers) {
  return Array.isArray(headers) && headers.every(h =>
    typeof h?.name === 'string' && typeof h.value === 'string');
}

function decode(content, id) {
  validate(content && typeof content === 'object' && !Array.isArray(content), 'Missing content at #' + id);
  // _file may hold an arbitrary path. Never follow it. _sha1 is a trace resource.
  if ('_file' in content || '_sha1' in content) return null;
  const text = content.text === undefined ? '' : content.text;
  validate(typeof text === 'string', 'Invalid content at #' + id);
  if (!content.encoding || content.encoding === 'utf-8') return enc.encode(text);
  validate(content.encoding === 'base64', 'Unsupported encoding at #' + id);
  try { return Uint8Array.from(atob(text), c => c.charCodeAt(0)); }
  catch { throw new InputError('Invalid base64 at #' + id); }
}

// A minimal HAR often leaves both size fields at -1. A positive wire length
// is only evidence of a missing decoded body for an unencoded response.
function missingResponse(method, r) {
  if (r.content.text !== undefined || method === 'HEAD' || r.status < 200 ||
      [204, 205, 304].includes(r.status) || (method === 'CONNECT' && r.status < 300)) return false;
  if (r.content.size > 0) return true;
  if (r.content.size === 0 || r.headers.some(h => {
    const key = h.name.toLowerCase();
    return key === 'transfer-encoding' ||
      (key === 'content-encoding' && h.value.trim().toLowerCase() !== 'identity');
  })) return false;
  if (r.bodySize > 0) return true;
  const length = header(r.headers, 'content-length')?.trim() ?? '';
  return /^[0-9]+$/.test(length) && /[1-9]/.test(length);
}

function compile(har) {
  const entries = har?.log?.entries;
  validate(Array.isArray(entries) && entries.length, 'No entries in log.entries.');
  return entries.map((entry, index) => {
    const id = index + 1, q = entry?.request, r = entry?.response;
    validate(typeof q?.url === 'string' && q.url && typeof q.method === 'string' &&
      q.method && validHeaders(q.headers), 'Invalid request at #' + id);
    validate(Number.isInteger(r?.status) && (r.status === -1 || r.status >= 100 && r.status <= 599) &&
      validHeaders(r.headers), 'Invalid response at #' + id);
    // Null = unresolved bytes. Undefined = no POST payload object was recorded.
    const post = q.method === 'POST' && q.postData != null ? decode(q.postData, id) : undefined;
    // A form field list cannot recover the incoming POST byte sequence.
    // Keep the stored candidate as-is, because Playwright still scores it.
    const postOmitted = q.method === 'POST' && post !== null && q.postData?.text === undefined &&
      (q.bodySize > 0 || (Array.isArray(q.postData?.params) && q.postData.params.length > 0));
    const body = decode(r.content, id);
    const location = REDIRECTS.has(r.status) ? header(r.headers, 'location') : undefined;
    return { id, url: q.url, method: q.method, headers: q.headers, keys: q.headers.map(pair),
      post, postOmitted, body, status: r.status, location, absent: body !== null && r.content.text === undefined,
      omitted: body !== null && missingResponse(q.method, r) };
  });
}

function boundary(headers) {
  const value = header(headers, 'content-type');
  return value?.includes('multipart/form-data') ? /boundary=(\S+)/.exec(value)?.[1] : undefined;
}

function payloadMatches(probe, candidate) {
  if (probe.post === undefined || candidate.post === undefined) return true;
  if (probe.post === null || candidate.post === null) return null;
  if (identical(probe.post, candidate.post)) return true;
  const a = boundary(probe.headers), b = boundary(candidate.headers);
  return !!(a && b && dec.decode(probe.post).replaceAll(a, '') ===
    dec.decode(candidate.post).replaceAll(b, ''));
}

function groupByEndpoint(rows) {
  const index = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.method, row.url]);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(row);
  }
  return (method, url) => index.get(JSON.stringify([method, url])) || [];
}

function select(probe, pool, method) {
  // Playwright scores every matching *recorded* header occurrence, but request
  // headers are a set. A second occurrence on a candidate can change the winner.
  const incoming = new Set(probe.keys);
  let best, score = -1, ties = 0, eligible = 0;
  for (const other of pool) {
    const match = method !== 'POST' || payloadMatches(probe, other);
    if (match === null) return { problem: 'external' };
    if (!match) continue;
    eligible++;
    let hits = 0;
    for (const key of other.keys) if (incoming.has(key)) hits++;
    if (hits > score) {
      best = other;
      score = hits;
      ties = 1;
    } else if (hits === score) ties++;
  }
  return best ? { best, score, ties, eligible } : { problem: 'missing' };
}

function resolve(probe, lookup) {
  let { method, url } = probe;
  const seen = new Set();
  let first;
  for (;;) {
    const hit = select(probe, lookup(method, url), method);
    first ??= hit;
    if (hit.problem) return { first, problem: hit.problem };
    const chosen = hit.best;
    if (seen.has(chosen.id)) return { first, problem: 'cycle' };
    seen.add(chosen.id);
    if (chosen.location === undefined) return { first, final: chosen };
    try { url = new URL(chosen.location, url).href; }
    catch { return { first, problem: 'bad-location' }; }
    if (([301, 302].includes(chosen.status) && method === 'POST') ||
        (chosen.status === 303 && !['HEAD', 'GET'].includes(method))) method = 'GET';
  }
}

// Return only row numbers, counts and categories. Raw HAR fields stay local.
function describe(source, { first, final, problem }) {
  const pick = first.best;
  const differences = [];
  if (pick && source.status !== -1 && pick.status !== -1) {
    if (source.status !== pick.status) differences.push('status');
    if (source.location !== pick.location) differences.push('location');
    // Redirect bodies are not fulfilled by a non-navigation HAR lookup.
    if (source.location === undefined && pick.location === undefined &&
        !source.omitted && !pick.omitted && source.body && pick.body && !identical(source.body, pick.body)) differences.push('body');
  }
  let kind;
  if (problem) kind = problem;
  else if (final.body === null || source.body === null || source.post === null) kind = 'external';
  else if (final.omitted || source.omitted) kind = 'omitted';
  else if (final.status === -1) kind = 'pending';
  else if (source.status === -1) kind = 'incomplete';
  else if (differences.length) kind = 'changed';
  else if (source.location !== undefined) kind = 'redirect';
  else kind = pick.id === source.id ? 'same' : 'equivalent';
  const missingAt = kind === 'omitted' ? [...new Set([
    ...(source.postOmitted || source.omitted ? [source.id] : []),
    ...(final?.omitted ? [final.id] : [])
  ])] : null;
  return {
    ...(missingAt ? { missingAt } : {}),
    id: source.id, method: METHODS.has(source.method) ? source.method : 'OTHER',
    recorded: source.status, first: pick?.id ?? null, selected: final?.id ?? null,
    status: final?.status ?? null, score: first.score ?? null, ties: first.ties ?? 0,
    eligible: first.eligible ?? 0, kind, differences,
    absentText: source.absent || !!pick?.absent,
  };
}

function asProbe(row, lastHeader) {
  if (!lastHeader) return row;
  const matches = h => h.name.toLowerCase() === lastHeader.toLowerCase();
  const last = row.headers.findLastIndex(matches);
  const headers = row.headers.filter((h, i) => i === last || !matches(h));
  return { ...row, headers, keys: headers.map(pair) };
}

// An exact byte key avoids expanding large payloads into arrays of numbers.
function signature(probe) {
  const prefix = JSON.stringify([probe.url, probe.method, [...new Set(probe.keys)].sort(),
    probe.post !== undefined, probe.post === null, boundary(probe.headers)]);
  let key = prefix;
  if (probe.post) {
    for (let i = 0; i < probe.post.length; i += 8192)
      key += String.fromCharCode(...probe.post.subarray(i, i + 8192));
  }
  return key;
}

function evaluate(rows, probes) {
  const lookup = groupByEndpoint(rows);
  const cache = new Map();
  return rows.map((row, i) => {
    const probe = probes[i];
    // Unknown incoming bytes must not share the cache entry of an empty POST.
    if (probe.postOmitted) return describe(row, { first: {}, problem: 'omitted' });
    const key = signature(probe);
    probe.signature = key;
    if (!cache.has(key)) cache.set(key, resolve(probe, lookup));
    return describe(row, cache.get(key));
  });
}

// Two identical lookup inputs cannot yield different completed responses in
// a single phase. Each change between consecutive occurrences imposes a cut.
// Take the latest legal gap for each earliest-ending unhit interval.
function partition(rows, probes) {
  const seen = new Map(), cuts = [];
  let lastCut = 0;
  for (const row of rows) {
    if (row.status === -1 || row.location !== undefined || row.body === null ||
        row.omitted || row.postOmitted || row.post === null) continue;
    const probe = probes[row.id - 1];
    const key = probe.signature;
    const previous = seen.get(key);
    if (previous && previous.id > lastCut &&
        (previous.status !== row.status || !identical(previous.body, row.body))) {
      lastCut = row.id - 1;
      cuts.push({ after: lastCut, witness: [previous.id, row.id] });
    }
    seen.set(key, row);
  }
  return cuts;
}

function withPhases(rows, cuts, name) {
  let phase = 0;
  return rows.map(row => {
    if (phase < cuts.length && cuts[phase].after < row.id) phase++;
    const marker = { name, value: String(phase) };
    return { ...row, headers: [...row.headers, marker], keys: [...row.keys, pair(marker)] };
  });
}

export const failures = ['changed', 'pending', 'missing', 'bad-location', 'cycle'];
export const unknowns = ['omitted', 'external'];
export function audit(har, { lastHeader } = {}) {
  if (lastHeader !== undefined)
    validate(typeof lastHeader === 'string' && /^[A-Za-z0-9_-]+$/.test(lastHeader), 'Invalid header name.');
  const rows = compile(har);
  const probes = rows.map(row => asProbe(row, lastHeader));
  const results = evaluate(rows, probes);
  const counts = {};
  for (const { kind } of results) counts[kind] = (counts[kind] ?? 0) + 1;
  const cuts = partition(rows, probes);
  let plan = null;
  if (cuts.length) {
    let name = 'x-replay-check-phase';
    const used = new Set(rows.flatMap(r => r.headers.map(h => h.name.toLowerCase())));
    while (used.has(name)) name += '-next';
    const phased = withPhases(rows, cuts, name);
    const phasedProbes = withPhases(probes, cuts, name);
    const after = evaluate(phased, phasedProbes);
    const completed = after.filter(r => r.recorded !== -1 && !['same', 'equivalent', 'redirect'].includes(r.kind));
    plan = { cuts, remainingCompleted: completed.map(r => r.id),
      pendingAfter: after.filter(r => r.kind === 'pending').length };
  }
  const exit = unknowns.some(k => counts[k]) ? 2 :
    failures.some(k => counts[k]) ? 1 : 0;
  return { schema: 1, mode: lastHeader ? 'last-header' : 'recorded',
    modifiedProbes: probes.filter((p, i) => p.headers.length !== rows[i].headers.length).length,
    total: rows.length, counts, plan, results, exit };
}
