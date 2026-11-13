import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CI_EXAMPLES, DOMAINS } from "./custom-domains";
import { customAnswer, oracleAnswer, rounded } from "./custom-engine";

/**
 * The custom data layer: the engine, reading every level through a host's grouped read (here
 * the reference one, `memorySource`, plain group-by and filter over the rows in memory), gives
 * the oracle's answer. Totals, ranking, Other, comparisons, cuts, formulas and fill are the
 * library's, composed of grouped reads; tenant, policy, locks, the source's where and the
 * range reach the host only as the request's bound filters.
 */
describe("a custom source equals the oracle", () => {
	for (const [name, inputs] of Object.entries(DOMAINS)) {
		it(`on ${name}`, async () => {
			await fc.assert(
				fc.asyncProperty(inputs, async (input) => {
					expect(rounded(await customAnswer(input))).toEqual(rounded(oracleAnswer(input)));
				}),
				{ numRuns: 300 },
			);
		}, 60_000);
	}

	it("on the hand-picked case-folding examples", async () => {
		for (const input of CI_EXAMPLES) {
			// oxlint-disable-next-line no-await-in-loop -- a handful of examples, one at a time
			expect(rounded(await customAnswer(input))).toEqual(rounded(oracleAnswer(input)));
		}
	});
});
