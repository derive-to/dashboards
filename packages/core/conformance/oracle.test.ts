import { describe, expect, it } from "vitest";
import { UTC_OFFSET } from "../src/index";
import { evaluate, OracleError } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";
import { CASES, type ConformanceCase, OWNER } from "./cases";
import { DERIVE_ROWS } from "./derive-rows";

const NOW = Date.UTC(2026, 10, 11) * 1000;
const CLOCK = {
	calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const,
	offsetAt: UTC_OFFSET,
};

function run(c: ConformanceCase) {
	try {
		const result = evaluate({
			model: deriveModel,
			data: DERIVE_ROWS,
			query: c.query,
			principal: c.principal ?? OWNER,
			...(c.locks === undefined ? {} : { locks: c.locks }),
			now: NOW,
			clock: CLOCK,
		});
		return {
			rows: result.rows,
			...(result.other ? { other: result.other } : {}),
			...(result.totals ? { totals: result.totals } : {}),
		};
	} catch (error) {
		if (error instanceof OracleError) return { error: error.code };
		throw error;
	}
}

describe("the oracle on the conformance set", () => {
	it.each(CASES.map((c) => [c.name, c] as const))("%s", (_name, c) => {
		expect(run(c)).toEqual(c.expect);
	});
});
