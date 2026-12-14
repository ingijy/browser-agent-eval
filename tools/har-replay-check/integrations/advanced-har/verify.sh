#!/usr/bin/env bash
# Exercise the adapter against the original library before applying the proposed change.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
pin=514fb93cb4ebc78d487a7edb68160ee3d1b5c6ac
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
git init -q
git fetch -q --depth=1 https://github.com/NoamGaash/playwright-advanced-har.git "$pin"
git checkout -q --detach FETCH_HEAD
test "$(git rev-parse HEAD)" = "$pin"
git apply --check "$here/round-robin.patch"
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm run lint

# Use the same installed browser for both builds. Stop any unhandled traffic.
cat > offline.config.cjs <<'CONFIG'
const { defineConfig, devices } = require("@playwright/test");
module.exports = defineConfig({
  testDir: "./tests", workers: 1, reporter: "line",
  use: { ...devices["Desktop Chrome"], channel: "chrome", offline: true, serviceWorkers: "block" }
});
CONFIG
mkdir -p node_modules/playwright-advanced-har
npm pack --ignore-scripts --silent > package-name.txt
tar -xzf "$(cat package-name.txt)" --strip-components=1 -C node_modules/playwright-advanced-har
cp "$here/round-robin.ts" "$here/polling.spec.ts" tests/
echo "Standalone matcher on unmodified upstream at $pin"
npm run test -- --config=offline.config.cjs polling.spec.ts
rm tests/round-robin.ts tests/polling.spec.ts
mv offline.config.cjs offline.config.cjs.tmp

git apply "$here/round-robin.patch"
git diff --check
npm run build
npm run lint
mv offline.config.cjs.tmp offline.config.cjs
cp "$here/exhaustive.spec.ts" tests/
echo "Patched library with offline browser tests"
npm run test -- --config=offline.config.cjs roundRobin.spec.ts exhaustive.spec.ts advancedMatchers.spec.ts customMatchers.spec.ts
rm tests/exhaustive.spec.ts
if [[ ${1:-} == --full ]]; then
  # The original setup records live demo sites. Run it only on request.
  cat > full.config.ts <<'CONFIG'
import config from "./playwright.config";
export default { ...config, use: { ...config.use, channel: "chrome" } };
CONFIG
  npm run test -- --config=full.config.ts --reporter=line --workers=1
fi
