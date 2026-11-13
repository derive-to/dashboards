import { describe, expect, it } from "vitest";
import { customAnswer, rounded } from "../laws/custom-engine";
import { Temporal } from "../src/time/temporal";
import { deriveModel } from "../test/fixtures/derive-model";
import { CASES, type ConformanceCase, OWNER } from "./cases";
import { ZONE_CASES } from "./cases-zones";
import { DERIVE_ROWS } from "./derive-rows";

/**
 * The hand-worked conformance set, through a custom source (the reference grouped read over
 * the rows in memory): every answer computed by hand, every fixture (exact numbers, buckets,
 * expressions, dates and zones, segments) read only through the custom contract.
 */
const NOW = new Date(Date.UTC(2026, 10, 11));
const UTC = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;

const run = (c: ConformanceCase) =>
	customAnswer({
		model: c.fixture?.model ?? deriveModel,
		data: c.fixture?.data ?? DERIVE_ROWS,
		query: c.query,
		principal: c.principal ?? OWNER,
		...(c.locks === undefined ? {} : { locks: c.locks }),
		now: c.now === undefined ? NOW : Temporal.Instant.from(c.now),
		calendar: c.calendar ?? UTC,
	});

describe("a custom source on the conformance set", () => {
	it.each(CASES.map((c) => [c.name, c] as const))("%s", async (_name, c) => {
		expect(rounded(await run(c))).toEqual(rounded(c.expect));
	});
	it.each(ZONE_CASES.map((c) => [c.name, c] as const))("zones: %s", async (_name, c) => {
		expect(rounded(await run(c))).toEqual(rounded(c.expect));
	});
});
