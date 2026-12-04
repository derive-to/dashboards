import { describe, expect, it } from "vitest";
import type { Calendar, WireQuery } from "../src/index";
import { parseWireQuery } from "../src/schema/query";
import { comparisonQuery, comparisonSpan } from "../src/time/compare";

const calendar: Calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 };
/** Microseconds since the epoch at midnight UTC of a day. */
const at = (day: string) => BigInt(Date.parse(`${day}T00:00:00Z`)) * 1000n;
const span = { from: at("2026-03-01"), to: at("2026-03-08") };

const counted = (back: number): unknown => ({
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
	time: {
		dimension: "task.created_at",
		range: { from: "2026-03-01", to: "2026-03-08" },
		compare: { back, unit: "week" },
	},
});

describe("a comparison a count of units back", () => {
	it("reads the same span moved back by that many units", () => {
		const query: WireQuery = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			time: {
				dimension: "task.created_at",
				range: { from: "2026-03-01", to: "2026-03-08" },
				compare: { back: 4, unit: "week" },
			},
		};
		const before = comparisonQuery(query, span, calendar);
		expect(before?.range.from.slice(0, 10)).toBe("2026-02-01");
		expect(before?.range.to.slice(0, 10)).toBe("2026-02-08");
		expect(before?.query.time?.compare).toBeUndefined();
	});

	it("is a query the schema reads, and a count below one is refused", () => {
		expect(parseWireQuery(counted(4)).ok).toBe(true);
		expect(parseWireQuery(counted(0)).ok).toBe(false);
	});
});

describe("a comparison into a shorter month", () => {
	const monthBack = (from: string, to: string) =>
		comparisonSpan(
			{ dimension: "task.created_at", range: { from, to }, compare: { back: 1, unit: "month" } },
			{ from: at(from), to: at(to) },
			calendar,
		);

	it("keeps its length when both ends clamp to the same month end", () => {
		const s = monthBack("2026-03-30", "2026-03-31");
		expect(s).toEqual({ from: at("2026-02-28"), to: at("2026-03-01") });
	});

	it("keeps its length when ends with times clamp to the same month end", () => {
		const hour = 3_600_000_000n;
		const s = comparisonSpan(
			{
				dimension: "task.created_at",
				range: { from: "2026-03-30T09:00:00Z", to: "2026-03-31T10:00:00Z" },
				compare: { back: 1, unit: "month" },
			},
			{ from: at("2026-03-30") + 9n * hour, to: at("2026-03-31") + 10n * hour },
			calendar,
		);
		expect(s).toEqual({ from: at("2026-02-28") + 9n * hour, to: at("2026-03-01") + 10n * hour });
	});

	it("moves both ends when they land on different days", () => {
		const s = monthBack("2026-03-30", "2026-04-01");
		expect(s).toEqual({ from: at("2026-02-28"), to: at("2026-03-01") });
	});

	it("moves a leap day back a year to the last day of February", () => {
		const s = comparisonSpan(
			{
				dimension: "task.created_at",
				range: { from: "2028-02-29", to: "2028-03-01" },
				compare: "previous_year",
			},
			{ from: at("2028-02-29"), to: at("2028-03-01") },
			calendar,
		);
		expect(s).toEqual({ from: at("2027-02-28"), to: at("2027-03-01") });
	});
});
