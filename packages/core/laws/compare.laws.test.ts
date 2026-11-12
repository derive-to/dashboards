import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	comparisonSpan,
	formatTextTime,
	parseTextTime,
	resolveRange,
	shiftInstant,
	UTC_OFFSET,
} from "../src/index";

describe("comparison spans", () => {
	const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
	const clock = { calendar, offsetAt: UTC_OFFSET };
	const at = (text: string) => parseTextTime(text) ?? Number.NaN;
	const instant = fc.integer({ min: at("1990-01-01T00:00:00Z"), max: at("2060-01-01T00:00:00Z") });
	const unit = fc.constantFrom("day", "week", "month", "quarter", "year" as const);

	it("format text time that parses back to the same instant", () => {
		fc.assert(
			fc.property(instant, (t) => parseTextTime(formatTextTime(t)) === t),
			{ numRuns: 5000 },
		);
	});

	it("put the previous period of a relative range directly before it, same number of units", () => {
		fc.assert(
			fc.property(instant, unit, fc.integer({ min: 1, max: 12 }), (now, u, last) => {
				const time = {
					dimension: "x.t",
					range: { last, unit: u, includeCurrent: false },
					compare: "previous_period" as const,
				};
				const span = resolveRange(time.range, now, calendar);
				if (span === undefined) return false;
				const previous = comparisonSpan(time, span, clock);
				return (
					previous.to === span.from && previous.from === shiftInstant(span.from, u, -last, clock)
				);
			}),
		);
	});

	it("give an explicit range with no grain the same length, ending where it starts", () => {
		fc.assert(
			fc.property(instant, fc.integer({ min: 1, max: 10 ** 12 }), (from, length) => {
				const span = { from, to: from + length };
				const time = {
					dimension: "x.t",
					range: { from: "", to: "" },
					compare: "previous_period" as const,
				};
				const previous = comparisonSpan(time, span, clock);
				return previous.to === span.from && previous.to - previous.from === length;
			}),
		);
	});

	it("clamp months and leap days", () => {
		expect(formatTextTime(shiftInstant(at("2026-03-31T10:00:00Z"), "month", -1, clock))).toBe(
			"2026-02-28T10:00:00.000000Z",
		);
		expect(formatTextTime(shiftInstant(at("2024-02-29T00:00:00Z"), "year", -1, clock))).toBe(
			"2023-02-28T00:00:00.000000Z",
		);
	});

	it("shift an explicit range with a grain by the buckets it spans", () => {
		const span = { from: at("2026-11-04T00:00:00Z"), to: at("2026-11-11T00:00:00Z") };
		const time = {
			dimension: "x.t",
			grain: "day" as const,
			range: { from: "", to: "" },
			compare: "previous_period" as const,
		};
		expect(comparisonSpan(time, span, clock)).toEqual({
			from: at("2026-10-28T00:00:00Z"),
			to: span.from,
		});
	});
});
