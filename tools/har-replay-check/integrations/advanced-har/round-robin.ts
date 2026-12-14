// Optional adapter for playwright-advanced-har 1.4.1. Copy this file into a test project.
// MIT. See UPSTREAM-LICENSE.txt for the original matcher code.
import type { Request } from "@playwright/test";
import type { Har } from "har-format";
import { defaultMatcher, type Matcher } from "playwright-advanced-har";

async function bestMatches(har: Har, request: Request, matcher: Matcher) {
	const scored = await Promise.all(
		har.log.entries
			.filter((entry) => !entry._apiRequest)
			.map(async (entry, index) => ({ entry, index, score: await matcher(request, entry) })),
	);
	const best = scored.reduce((max, { score }) => (score > max ? score : max), -1);
	return scored.filter(({ score }) => score >= 0 && score === best);
}

/** Cycle through equally good matches in recording order, independently for each loaded HAR. */
export function roundRobin(matcher: Matcher = defaultMatcher) {
	const cursors = new WeakMap<Har, Map<string, number>>();
	return {
		async findEntry(har: Har, request: Request) {
			const matches = await bestMatches(har, request, matcher);
			if (matches.length < 2) return matches[0]?.entry ?? null;

			// The same URL can have different winning groups, e.g. two distinct POST bodies.
			const key = matches.map(({ index }) => index).join(",");
			let positions = cursors.get(har);
			if (!positions) {
				positions = new Map();
				cursors.set(har, positions);
			}
			const next = positions.get(key) ?? 0;
			positions.set(key, (next + 1) % matches.length);
			return matches[next].entry;
		},
	};
}
