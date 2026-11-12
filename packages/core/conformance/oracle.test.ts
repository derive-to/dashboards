import { describe, expect, it } from "vitest";
import { evaluate, OracleError, type OracleInput } from "../src/oracle/index";
import { Temporal } from "../src/time/temporal";
import { deriveModel } from "../test/fixtures/derive-model";
import { CASES, type ConformanceCase, OWNER } from "./cases";
import { ZONE_CASES } from "./cases-zones";
import { DERIVE_ROWS } from "./derive-rows";

const NOW = new Date(Date.UTC(2026, 10, 11));
const UTC = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;

function inputOf(c: ConformanceCase): OracleInput {
	return {
		model: c.fixture?.model ?? deriveModel,
		data: c.fixture?.data ?? DERIVE_ROWS,
		query: c.query,
		principal: c.principal ?? OWNER,
		...(c.locks === undefined ? {} : { locks: c.locks }),
		now: c.now === undefined ? NOW : Temporal.Instant.from(c.now),
		calendar: c.calendar ?? UTC,
	};
}

function run(c: ConformanceCase) {
	try {
		const result = evaluate(inputOf(c));
		const { columns: _columns, ...answer } = result;
		return answer;
	} catch (error) {
		if (error instanceof OracleError) return { error: error.code };
		throw error;
	}
}

describe("the oracle on the conformance set", () => {
	it.each(CASES.map((c) => [c.name, c] as const))("%s", (_name, c) => {
		expect(run(c)).toEqual(c.expect);
	});

	it.each(ZONE_CASES.map((c) => [c.name, c] as const))("zones: %s", (_name, c) => {
		expect(run(c)).toEqual(c.expect);
	});
});
