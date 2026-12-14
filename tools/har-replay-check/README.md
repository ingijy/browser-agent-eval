# HAR Replay Check

> This directory preserves v0.1.2 for the shopping benchmark. For the latest CLI, GitHub Action and issue tracker, see the [standalone project](https://github.com/ingijy/har-replay-check).

**Will Playwright replay the response you recorded?** An offline preflight for `routeFromHAR` fixtures. Zero runtime dependencies. Node.js 20.12+. [中文说明](README.zh-CN.md) · [Study and reproduction](study/README.md) · [Contribute](CONTRIBUTING.md)

A cart is empty, then a user adds an item. Both reads return HTTP 200. If the requests look identical to the HAR matcher, both can replay the empty cart. This tool shows the winning row for every recorded request and tests where a phase change would help.

| Six-request example | Requests 1–3 select | Requests 4–6 select | Changed responses |
|---|---|---|---:|
| [Recorded without a phase](examples/cart.har) | 1, 2, 3 | **1, 2, 3** | 3 |
| [One phase change after #3](examples/cart-phased.har) | 1, 2, 3 | **4, 5, 6** | 0 |

These selections were [checked with Playwright's own HAR backend](study/conformance-results.json). In a [simulated HTTP cart](examples/benchmark.mjs) using this repository's verifier, stale data produced a false pass in one order and a false failure in the reverse order. The parent storefront itself uses local storage.

For repeated polls that should cycle in order, try the [optional playwright-advanced-har adapter](integrations/advanced-har/README.md). It runs against the unmodified 1.4.1 library. Check for missing bodies before choosing a replay strategy.

## Try it

From a fresh checkout, no install or browser download is needed for the CLI.

```sh
git clone --depth 1 https://github.com/ingijy/browser-agent-eval.git
cd browser-agent-eval/tools/har-replay-check
node cli.mjs examples/cart.har
# Expected exit 1. Rows 4, 5 and 6 select rows 1, 2 and 3.
node cli.mjs examples/cart-phased.har
# Expected exit 0. Each request selects its own row.
```

For a **local viewer**, run `node viewer/build.mjs`, then open `har-replay-check.html` in a browser. Try both built-in examples or drop a plain HAR onto the page. It works offline. The generated file contains both examples and the same matcher as the CLI.

## Use it on a test suite

Record with embedded content. Wait for the responses your test depends on before closing the context. This example assumes a Playwright page and a controlled test environment.

```js
await page.routeFromHAR('cart.har', {
  url: '**/api/cart',
  update: true,
  updateContent: 'embed',
  updateMode: 'minimal'
});
// Perform the test steps. Close the browser context to flush the HAR.
```

Run the check after recording and before accepting a fixture update. In CI, scan only the relevant recordings. Pass each file as a separate argument.

```sh
node cli.mjs cart.har
node cli.mjs --json cart.har orders.har > report.json
node cli.mjs --last-header X-Test-Phase cart.har
```

| Exit | Meaning |
|---|---|
| 0 | No predicted failures. Inspect `incomplete` warnings even when the exit is 0. |
| 1 | A selected response changed, a lookup selected status −1, or a redirect is broken. |
| 2 | A file or argument is invalid, unsupported, omitted or references external content. Takes precedence across files. |

The CLI numbers files and entries from 1. The JSON report includes `first` (first selected entry), `selected` (terminal entry), first-hop header score, tie count, differences and a simulated phase plan. Identifiers, URL strings, header fields, payloads and file paths are excluded. Totals and row order can still convey information. Review reports before sharing.

To install a local command, run `npm pack` here and install the resulting archive with `npm install --save-dev ./har-replay-check-0.1.2.tgz` in a consuming project. The distribution is available from this source directory. No registry account is required. The archive contains the CLI, matcher, two samples and viewer builder. The full study and test suite live in the checkout.

For a GitHub Actions job that already checks out this tool and has Node.js 20.12+ available, a fixture check can be as small as this step.

```yaml
- name: Check recorded cart responses
  run: node tools/har-replay-check/cli.mjs tests/fixtures/cart.har
```

Adapt the fixture path to your repository. The command exits 1 for the deliberately stale cart example.

## Read a finding

- **changed** means first-hop status, direct body bytes or redirect Location differ. Responses with the same status can still differ. When inline text is missing, `absentText` records that fact. When a response can carry a body and its decoded size is positive, missing text means missing evidence. If the size is unknown, a positive bodySize or Content-Length on an unencoded response also signals missing bytes. This fallback does not apply to compressed or transfer-encoded data. Without that evidence, the model uses zero bytes for absent text.
- **same / equivalent** means the request selected itself, or selected a different row with the same measured outcome. Other response headers, cookies and timing are outside the comparison.
- **pending** means the selected response has status −1. Playwright 1.62.1 leaves the route pending. **incomplete** means an unfinished source row instead selects a completed response.
- **redirect** means the chain resolved. Compare the terminal entry in the report. **cycle**, **missing** and **bad-location** identify a broken chain.
- **external / omitted** means some bytes are unavailable. This includes incoming POSTs with form fields or a positive body size but no raw text. A list of form fields cannot reconstruct the exact request bytes. Missing evidence takes precedence over a body difference. `missingAt` lists the original row numbers to inspect. Three incomplete rows can affect six lookups if earlier matches hide later complete entries. Check for a complete copy with the same request and expected response before changing the order. When re-recording, wait for response bodies to finish downloading. Use plain embedded JSON. The tool never opens sidecars or decompresses archives. The CLI accepts up to 64 MiB per file and the viewer accepts 32 MiB.

Playwright [matches method and URL strictly](https://playwright.dev/docs/mock#replaying-from-har). Its [implementation](https://github.com/microsoft/playwright/blob/v1.62.1/packages/playwright-core/src/server/harBackend.ts) checks POST bytes when both sides provide a body, with a multipart boundary exception. PUT and PATCH payloads do not disambiguate entries. A candidate gets one point per matching recorded header occurrence. Equal scores preserve file order. Matches are reusable.

## Act on a finding

1. Compare the reported row numbers locally. Check whether the test actually needs both states. Repeated polling with equivalent results can be intentional.
2. For state changes, use separate fixtures or a test-only phase header. Apply the same phase convention when recording and replaying. Advance it at a deterministic action boundary, never on a timer. Scope it to a controlled test origin.
3. Check the simulated `remainingCompleted` and `pendingAfter` values. Use `--last-header NAME` to model a client that sends only the final occurrence of a repeated header. It keeps all headers on the recorded candidates. This is a sensitivity check.
4. Re-record and run the real browser test. Confirm the state **after** the mutation. A fresh 200 alone proves very little.

The [phase algorithm](study/README.md#when-is-the-phase-count-minimal) minimizes splits for indistinguishable completed inputs in file order. Header weighting, concurrent requests, redirects and unfinished recordings can still interfere. No source fixture is rewritten.

## Browser integration check

Run from this directory inside a checkout with the parent dependencies installed. With Node 24, run `npm ci --ignore-scripts` at the repository root, then `npx playwright install chromium`. From this directory, run `npm run check:browser`. To use an installed Google Chrome instead of downloading a browser, set `BROWSER_CHANNEL=chrome` before running the check.

[The optional browser suite](study/browser.mjs) opens the generated file, imports a fictional recording, checks the JSON download, and uses `page.routeFromHAR` on a synthetic shop. It checks actual response bodies and sends the resulting cart through the parent verifier in both orders. No sampled third-party site or recorded URL is needed. A passing browser check does not establish behavior in another application.

## Evidence and limits

In a [pinned convenience sample](study/README.md) of 71 HAR files, two rows required external data and two lookups depended on missing body bytes. For the other 630 requests, selected entry, status and body agreed with Playwright 1.62.1 under each of two header assumptions. Ten responses changed in the original-header scenario. Six changed in the alternative. Several are intentional stress fixtures. The sample cannot establish a population error rate or a failing upstream test.

This is a model of non-navigation lookups under recorded headers. Real browsers can send different headers or bodies. Service workers, custom matching, navigation restarts and route fallback can change outcomes. Large groups of distinct requests at one endpoint can take quadratic time. Use a small test fixture. The CLI itself never contacts recorded sites.

See [verification scripts](study/README.md#reproduce), [the issue guide](CONTRIBUTING.md) and [release notes](CHANGELOG.md). The [MIT license](LICENSE) covers this tool directory only. Upstream fixtures remain with their original projects. Developed with AI assistance.
