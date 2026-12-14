// Compare the ten unmodified matcher tests before and after patching.
// New errors, skipped tests, and differing outcomes are regressions.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const report = JSON.parse(readFileSync(process.argv[2], "utf8"));
assert.deepEqual(report.errors, []);
const known = new Map([
  ["sanity", "net::ERR_INTERNET_DISCONNECTED at https://demo.playwright.dev/todomvc"],
  ["sanity with matcher", "net::ERR_INTERNET_DISCONNECTED at https://demo.playwright.dev/todomvc"],
  ["get 500 errors", "net::ERR_HTTP_RESPONSE_CODE_FAILURE at https://noam-gaash.co.il/"],
]);
const specs = report.suites.flatMap(suite => suite.specs);
assert.equal(specs.length, 10);
let failures = 0;
for (const { file, title, tests } of specs) {
  assert.equal(tests.length, 1);
  assert.equal(tests[0].results.length, 1);
  const result = tests[0].results[0];
  if (result.status === "passed") {
    console.log(file, title, "passed");
    continue;
  }
  const message = known.get(title);
  assert.equal(result.status, "failed");
  assert.ok(file.endsWith("customMatchers.spec.ts") && message);
  assert.equal(result.errors.length, 1);
  assert.ok(result.errors[0].message.includes(message), result.errors[0].message);
  failures++;
  console.log(file, title, "failed in offline Chrome", message);
}
assert.equal(report.stats.unexpected, failures);
assert.equal(Number(process.argv[3]), failures ? 1 : 0);
