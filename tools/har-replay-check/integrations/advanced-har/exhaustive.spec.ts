// Optional, separate from the proposed upstream change. Put in tests/ after npm run build.
import { test, expect } from "@playwright/test";
import type { Request } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Har } from "har-format";
import { roundRobin, type Matcher } from "../lib";
import { findEntry } from "../lib/utils/serveFromHar";
import { strict as assert } from "node:assert";

test("filter and cycle the winning group under every mask and score combination", async () => {
	const scores = [-2, -1, -0.5, 0, 0.25, 1, NaN, Infinity];
	const request = {} as Request;
	let checked = 0;
	for (let mask = 0; mask < 8; mask++) {
		const har = JSON.parse(readFileSync("tests/har/differentNumbers.har", "utf8")) as Har;
		const rows = har.log.entries;
		rows.forEach((row, i) => (row._apiRequest = !!(mask & (1 << i))));
		const positions = new Map<string, number>();
		let values: number[] = [];
		const score: Matcher = async (_, entry) => values[rows.indexOf(entry)];
		const chooser = roundRobin(score);
		for (const a of scores) for (const b of scores) for (const c of scores) {
			values = [a, b, c];
			const eligible = [0, 1, 2].filter(i => !rows[i]._apiRequest && values[i] >= 0);
			const winners = eligible.filter(i => !eligible.some(j => values[j] > values[i]));
			const key = winners.join("-");
			assert.equal(await findEntry(har, request, score), rows[winners[0]] ?? null);
			for (let i = 0; i < 4; i++) {
				const n = positions.get(key) ?? 0;
				const expected = winners.length ? rows[winners[n % winners.length]] : null;
				assert.equal(await chooser.findEntry(har, request), expected);
				positions.set(key, n + 1);
				checked++;
			}
		}
	}
	expect(checked).toBe(16384);
});
