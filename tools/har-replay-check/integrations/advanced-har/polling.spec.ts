import { expect } from "@playwright/test";
import { test } from "playwright-advanced-har";
import { writeFile } from "node:fs/promises";
import { roundRobin } from "./round-robin";

test.use({ offline: true, serviceWorkers: "block" });
test("replay independent polling endpoints, then wrap around", async ({ page, advancedRouteFromHAR }, testInfo) => {
	const poll = "https://shop.example/poll";
	const other = "https://shop.example/other";
	const file = testInfo.outputPath("sample.har");
	const entry = (url: string, text: string) => ({
		request: { url, method: "GET", headers: [] },
		response: {
			status: 200,
			headers: [{ name: "Content-Type", value: "text/plain" }],
			content: { text, mimeType: "text/plain" },
		},
	});
	const entries = [entry(poll, "queued"), entry(other, "new"), entry(poll, "ready"), entry(other, "read")];
	await writeFile(file, JSON.stringify({ log: { version: "1.2", entries } }));
	await advancedRouteFromHAR(file, { matcher: roundRobin() });
	const results = [];
	for (const url of [poll, other, poll, other, poll]) results.push(await (await page.goto(url))?.text());
	expect(results).toEqual(["queued", "new", "ready", "read", "queued"]);
});
