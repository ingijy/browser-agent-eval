# Contributing to HAR Replay Check

A small failing fixture is the most useful contribution. Please [open an issue in the parent repository](https://github.com/ingijy/browser-agent-eval/issues/new) with a title starting with `[HAR]`.

- Include the Playwright and Node versions, the command, expected selection and actual selection by row number.
- Build a **synthetic** example with `https://shop.example/`. Keep the request method, duplicates, order and relevant equality relationships. Replace every actual body, cookie, header value and identifier. Never attach a raw recording, trace, token or personal data.
- State whether you observed the behavior in a browser, a lookup or this analyzer. Mention any custom routing or service worker.

For a code change, add a focused test. Run `npm test` here. For matcher changes, also run `node study/conformance.mjs` with Playwright 1.62.1 and report any other versions tested. For viewer changes, run `node viewer/build.mjs`, open the generated file and check the sample and its phased version in both languages. Keep generated viewer output and downloaded recordings out of Git.

## Release checks

1. Re-run the unit tests, synthetic comparisons and the pinned study. Explain changes in the counts and document version limits.
2. Pack with `npm pack`. Install the resulting archive in an empty directory and check both example exit codes. Confirm that only the two fictional HARs are included.
3. Review the CLI and exported JSON for any reflected input. Keep the public study limited to pins, hashes, row numbers and aggregate observations.
4. Update the version, changelog, docs and viewer footer together. Link a commit from any announcement.
