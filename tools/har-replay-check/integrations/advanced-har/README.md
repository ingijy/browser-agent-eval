# Opt-in HAR rotation

For a project using playwright-advanced-har 1.4.1, copy `round-robin.ts` and `polling.spec.ts` into the same test folder. Keep the license notice. With Playwright Test and Chromium installed, run `npx playwright test polling.spec.ts --no-deps`. The example uses two fictional polling endpoints and offline browser routing.

```ts
import { roundRobin } from "./round-robin";

await advancedRouteFromHAR("poll.har", { matcher: roundRobin() });
```

Use `roundRobin(yourScoreFunction)` to supply your own scorer. Negative scores and API entries are skipped. The highest scoring entries rotate in recording order, wrapping to the first after the last. Separate loaded HARs and different sets of winners maintain independent positions. Async scoring advances the cursor on completion. Keep order-sensitive requests sequential.

Check the fixture for missing bytes first. A loop is a poor fit when additional polls must preserve the last result, or a write must happen before the next result is visible. The adapter does not change the HAR and cannot restore missing responses.

The alternative `round-robin.patch` is for [the library itself](https://github.com/NoamGaash/playwright-advanced-har/issues/2) at `514fb93cb4ebc78d487a7edb68160ee3d1b5c6ac`. Apply it in a separate clean checkout. The patch exports the helper directly from the package. Use either the patch or the standalone adapter.

## Reproduce the comparison

From this directory, run `bash verify.sh` on Linux with Git, Node 24, npm and Google Chrome installed. It fetches a pinned Git checkout into a temporary directory, installs the locked dependencies with lifecycle scripts off, then builds and lints the original and patched source. The browser tests run offline. The separate score check covers 4,096 combinations of scores and API flags, each with four draws.

Use `bash verify.sh --full` to run the upstream suite as well. Its setup needs live demo services. Run this mode on a clean CI host. Neither mode publishes a package or touches your working tree.

To decide when to use rotation, run [HAR Replay Check](../../README.md) first. Review the recorded requests and tied scores manually. The checker models Playwright's built-in lookup. A custom scorer may produce different matches.
