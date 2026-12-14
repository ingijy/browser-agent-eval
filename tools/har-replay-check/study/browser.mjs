// Opt-in integration checks. Only synthetic HTTP fixtures are used.
// The recorded sites in the public study are never contacted.
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { audit } from '../audit.mjs';
import { build } from '../viewer/render.mjs';
import { verify as score } from '../../../src/verifier.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const channel = process.env.BROWSER_CHANNEL;
const site = 'https://shop.example/';
const json = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));

async function exerciseViewer(context, directory) {
  const file = join(directory, 'viewer.html');
  await writeFile(file, build());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(pathToFileURL(file).href);
    assert.deepEqual(errors, []);
    assert.equal(await page.locator('#n1').textContent(), '3');
    await page.locator('#filter').selectOption('changed');
    assert.equal(await page.locator('#rows tr').count(), 3);
    await page.locator('#after').click();
    assert.equal(await page.locator('#n1').textContent(), '0');
    await page.locator('#lang').click();
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
    await page.setViewportSize({ width:390, height:844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const example = await json('../examples/cart.har');
    const secret = 'private-fixture-sentinel';
    example.log.entries[0].response.content.text = secret;
    await page.locator('#file').setInputFiles({
      name:'test.har', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(example))
    });
    await page.getByText('本地录制', { exact:true }).waitFor();
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save').click()]);
    const bytes = await readFile(await download.path(), 'utf8');
    assert.ok(!bytes.includes(secret));
    assert.deepEqual(JSON.parse(bytes), audit(example));
    const partial = structuredClone(example.log.entries[0]);
    partial.response.content = { size:-1 };
    partial.response.headers = [{name:'Content-Length',value:'2'}];
    const complete = structuredClone(partial);
    complete.response.content.text = '[]';
    await page.locator('#file').setInputFiles({
      name:'partial.har', mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({log:{entries:[partial,complete]}}))
    });
    await page.getByText('1 条记录缺少正文，影响 2 次匹配。', {exact:true}).waitFor();
    assert.equal(await page.locator('#n1').textContent(), '0');
    await page.locator('#lang').click();
    await page.getByText('1 missing body · 2 affected lookups', {exact:true}).waitFor();
    assert.equal(await page.getByText(/Missing bytes at #1/).count(), 2);
    console.log('Viewer verified one incomplete recording affecting two lookups in both languages.');
    assert.deepEqual(errors, []);
    console.log('Viewer passed: filter, phase example, Chinese UI, mobile width, local import and JSON export.');
  } finally { await page.close(); }
}

// A new page and HAR router per case avoid mixing recordings. The document
// itself is intercepted. Unmatched requests are aborted, never forwarded.
async function replay(context, directory, label, har) {
  const expected = audit(har);
  const numbered = structuredClone(har);
  numbered.log.entries.forEach((e, i) => {
    assert.equal(new URL(e.request.url).origin, new URL(site).origin);
    e.response.headers.push({name:'X-Test-Row', value:String(i + 1)});
  });
  const file = join(directory, label + '.har');
  await writeFile(file, JSON.stringify(numbered));
  const page = await context.newPage();
  try {
    await page.routeFromHAR(file, { notFound:'abort' });
    await page.route(site, route => route.fulfill({
      contentType:'text/html',
      body:'<!doctype html><link rel="icon" href="data:,"><title>Local cart</title>'
    }));
    await page.goto(site);
    const out = [];
    for (const { request } of har.log.entries) {
      const result = await page.evaluate(async q => {
        const res = await fetch(q.url, {
          method:q.method, headers:q.headers.map(h => [h.name,h.value]),
          body:q.postData?.text, signal:AbortSignal.timeout(5000)
        });
        return { row:Number(res.headers.get('x-test-row')), status:res.status, body:await res.text() };
      }, request);
      const prediction = expected.results[out.length];
      assert.equal(result.row, prediction.selected, label + ' row ' + prediction.id);
      assert.equal(result.status, 200);
      assert.equal(result.body, har.log.entries[prediction.selected - 1].response.content.text);
      out.push(result);
    }
    return out;
  } finally { await page.close(); }
}

async function checkShopping(context, directory) {
  const products = await json('../../../data/products.json');
  const task = await json('../../../tasks/keyboard_001.json');
  const cart = id => [{ product_id:id, quantity:1 }];
  const verdict = state => score(task, state, products).status;
  const good = cart('product_01'), bad = cart('product_02');
  assert.equal(verdict(good), 'PASS');
  assert.equal(verdict(bad), 'FAIL');
  for (const [first, second] of [[good,bad], [bad,good]]) {
    for (const phased of [false,true]) {
      const entries = [first,second].map((state, i) => ({
        request: { method:'GET', url:site + 'api/cart',
          headers:phased ? [{name:'X-Test-Phase',value:String(i)}] : [] },
        response:{ status:200, headers:[{name:'Content-Type',value:'application/json'}],
          content:{ mimeType:'application/json',text:JSON.stringify(state) } }
      }));
      const label = verdict(second) + (phased ? '-phased' : '-baseline');
      const actual = await replay(context,directory,label,{ log:{ version:'1.2',entries } });
      const observed = verdict(JSON.parse(actual[1].body));
      assert.equal(observed, verdict(phased ? second : first));
      console.log(label + ' | expected ' + verdict(second) + ' | observed ' + observed);
    }
  }
}

const browser = await chromium.launch({ headless:true, ...(channel ? {channel} : {}) });
try {
  const directory = await mkdtemp(join(tmpdir(),'har-replay-browser-'));
  try {
    console.log('Playwright ' + require('playwright/package.json').version + ' / Chromium ' + browser.version());
    const context = await browser.newContext({ locale:'en-US', serviceWorkers:'block', acceptDownloads:true });
    context.setDefaultTimeout(10000);
    const unexpected = [];
    await context.route(/^https?:/, route => {
      unexpected.push('network');
      return route.abort();
    });
    await exerciseViewer(context,directory);
    for (const name of ['cart','cart-phased']) {
      const observed = await replay(context,directory,name,await json('../examples/' + name + '.har'));
      const indices = observed.map(r=>r.row);
      assert.deepEqual(indices, name === 'cart' ? [1,2,3,1,2,3] : [1,2,3,4,5,6]);
      console.log(name + ' selected ' + indices.join(','));
    }
    await checkShopping(context,directory);
    assert.deepEqual(unexpected,[]);
    await context.close();
    console.log('All browser checks passed. No requests escaped fixture routing.');
  } finally { await rm(directory, {recursive:true,force:true}); }
} finally { await browser.close(); }
