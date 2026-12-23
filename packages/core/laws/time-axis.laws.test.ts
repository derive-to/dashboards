import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Calendar, Grain, ResultColumn } from "../src/index";
import { bucketWithin, timeAxis } from "../src/result/time-axis";
import { bucketLabel, bucketLabels } from "../src/time/bucket";
import { formatTextTime, MICROS_PER_HOUR, type Micros } from "../src/time/instant";
import { at } from "./time-setup";

/**
 * The time axis of an answer is the engine's own buckets, as instants. A chart draws time from
 * it and marks a bucket whose value is not whole, so it must agree with the calendar that named
 * the buckets, in every zone and across every clock change: no client works a bucket's end out
 * again. The laws hold for any range, grain, zone, week start and fiscal year.
 */
const ZONES = [
	"UTC",
	"America/New_York",
	"Europe/London",
	"Asia/Kolkata",
	"Australia/Lord_Howe",
	"Pacific/Chatham",
	"America/St_Johns",
	"Asia/Kathmandu",
	"Pacific/Apia",
];
const GRAINS: readonly Grain[] = ["minute", "hour", "day", "week", "month", "quarter", "year"];
/** The most buckets a generated range may hold at a grain: enough to cross clock changes and years. */
const WIDEST: Record<Grain, number> = {
	minute: 90,
	hour: 60,
	day: 45,
	week: 12,
	month: 20,
	quarter: 9,
	year: 4,
};
const HOURS: Record<Grain, number> = {
	minute: 1 / 60,
	hour: 1,
	day: 24,
	week: 168,
	month: 744,
	quarter: 2208,
	year: 8784,
};

const START = BigInt(Date.UTC(2024, 0, 1)) * 1000n;
const YEARS_3 = 3 * 366 * 24 * 3600;

const cases = fc
	.record({
		zone: fc.constantFrom(...ZONES),
		grain: fc.constantFrom(...GRAINS),
		weekStart: fc.constantFrom(0 as const, 1 as const, 6 as const),
		fiscalYearStartMonth: fc.integer({ min: 1, max: 12 }),
		from: fc.integer({ min: 0, max: YEARS_3 }).map((s) => START + BigInt(s) * 1_000_000n),
		width: fc.double({ min: 0.01, max: 1, noNaN: true }),
	})
	.map((c) => {
		const calendar: Calendar = {
			timezone: c.zone,
			weekStart: c.weekStart,
			fiscalYearStartMonth: c.fiscalYearStartMonth,
		};
		const hours = c.width * WIDEST[c.grain] * HOURS[c.grain];
		const length = BigInt(Math.ceil(hours * Number(MICROS_PER_HOUR)));
		return { calendar, grain: c.grain, span: { from: c.from, to: c.from + length } };
	});

const columnsOf = (grain: Grain): ResultColumn[] => [
	{ id: "t", role: "time", label: "When", type: "time", member: "task.createdAt", grain },
	{ id: "m1", role: "measure", label: "Tasks", type: "int" },
];

/** The axis of an answer with a row for every bucket of the span, as an engine's zero fill gives. */
function axisOf(
	c: { calendar: Calendar; grain: Grain; span: { from: Micros; to: Micros } },
	now: Micros = c.span.to,
) {
	const labels = bucketLabels(c.span, c.grain, c.calendar);
	const range = { from: formatTextTime(c.span.from), to: formatTextTime(c.span.to) };
	const rows = labels.map((label) => [label, 1] as const);
	const axis = timeAxis(
		{ columns: columnsOf(c.grain), rows },
		{ range, calendar: c.calendar, now },
	);
	const buckets = (axis?.buckets ?? []).map((b) => ({
		...b,
		start: at(b.from),
		end: at(b.to),
	}));
	return { labels, buckets };
}

describe("the time axis of an answer", () => {
	it("has one bucket per label the engine names, in the engine's order", () => {
		fc.assert(
			fc.property(cases, (c) => {
				const { labels, buckets } = axisOf(c);
				expect(buckets.map((b) => b.label)).toEqual(labels);
			}),
		);
	});

	it("names each bucket for every instant in it: its first, and the last before the next", () => {
		fc.assert(
			fc.property(cases, (c) => {
				for (const b of axisOf(c).buckets) {
					expect(b.end).toBeGreaterThan(b.start);
					expect(bucketLabel(b.start, c.grain, c.calendar)).toBe(b.label);
					expect(bucketLabel(b.end - 1n, c.grain, c.calendar)).toBe(b.label);
				}
			}),
		);
	});

	it("leaves no gap and no overlap: each bucket ends where the next starts, and they cover the range", () => {
		fc.assert(
			fc.property(cases, (c) => {
				const { buckets } = axisOf(c);
				buckets.slice(1).forEach((b, i) => {
					expect(b.start).toBe(buckets[i]?.end);
				});
				expect(buckets.at(0)?.start).toBeLessThanOrEqual(c.span.from);
				expect(buckets.at(-1)?.end).toBeGreaterThanOrEqual(c.span.to);
			}),
		);
	});

	it("marks a bucket partial exactly when the range covers only part of it, at that end", () => {
		fc.assert(
			fc.property(cases, (c) => {
				for (const b of axisOf(c).buckets) {
					const start = c.span.from > b.start;
					const end = c.span.to < b.end;
					const expected = start && end ? "both" : start ? "start" : end ? "end" : undefined;
					expect(b.partial).toBe(expected);
				}
			}),
		);
	});

	it("marks the bucket now falls in as still running, and no other for being later", () => {
		fc.assert(
			fc.property(cases, fc.double({ min: 0, max: 1, noNaN: true }), (c, share) => {
				const length = Number(c.span.to - c.span.from);
				const now = c.span.from + BigInt(Math.floor(length * share));
				const asRead = axisOf(c).buckets;
				for (const [i, b] of axisOf(c, now).buckets.entries()) {
					// From its first instant: a read's now is floored, so its minute has just begun.
					const running = b.start <= now && now < b.end;
					const starts = asRead[i]?.partial === "start" || asRead[i]?.partial === "both";
					expect(b.partial).toBe(running ? (starts ? "both" : "end") : asRead[i]?.partial);
				}
			}),
		);
	});

	it("reads one bucket as the axis does: marked alike, its range the part of it the range covers", () => {
		fc.assert(
			fc.property(cases, fc.double({ min: 0, max: 1, noNaN: true }), (c, share) => {
				const range = { from: formatTextTime(c.span.from), to: formatTextTime(c.span.to) };
				const length = Number(c.span.to - c.span.from);
				const now = c.span.from + BigInt(Math.floor(length * share));
				for (const b of axisOf(c, now).buckets) {
					const moment = { epochNanoseconds: now * 1000n };
					const read = bucketWithin({ from: b.from, to: b.to }, range, moment);
					const end = b.start <= now && now < b.end ? now : c.span.to;
					expect(read.partial).toBe(b.partial);
					expect(at(read.from)).toBe(b.start > c.span.from ? b.start : c.span.from);
					expect(at(read.to)).toBe(b.end < end ? b.end : end);
				}
			}),
		);
	});
});

describe("the time axis of an answer, by example", () => {
	const calendar: Calendar = {
		timezone: "America/New_York",
		weekStart: 1,
		fiscalYearStartMonth: 1,
	};
	const range = { from: "2026-10-28T04:00:00.000000Z", to: "2026-11-04T17:00:00.000000Z" };
	const read = { range, calendar, now: at(range.to) };

	it("a week still running: partial at its end; a day of 25 hours across the clock change", () => {
		const weeks = timeAxis(
			{
				columns: columnsOf("week"),
				rows: [
					["2026-10-26", 4],
					["2026-11-02", 1],
				],
			},
			read,
		);
		expect(weeks).toEqual({
			grain: "week",
			buckets: [
				{
					label: "2026-10-26",
					from: "2026-10-26T04:00:00.000000Z",
					to: "2026-11-02T05:00:00.000000Z",
					partial: "start",
				},
				{
					label: "2026-11-02",
					from: "2026-11-02T05:00:00.000000Z",
					to: "2026-11-09T05:00:00.000000Z",
					partial: "end",
				},
			],
		});
		const days = timeAxis({ columns: columnsOf("day"), rows: [["2026-11-01", 2]] }, read);
		expect(days?.buckets).toEqual([
			{
				label: "2026-11-01",
				from: "2026-11-01T04:00:00.000000Z",
				to: "2026-11-02T05:00:00.000000Z",
			},
		]);
	});

	it("lists only the buckets the rows name, each once, in time order, totals and Other included", () => {
		const columns: ResultColumn[] = [
			...columnsOf("day").slice(0, 1),
			{ id: "d1", role: "dimension", label: "Status", type: "string", member: "task.status" },
			...columnsOf("day").slice(1),
		];
		const rows = [
			["2026-11-03", "open", 2],
			["2026-10-30", "open", 1],
			["2026-11-03", { mark: "other" }, 5],
			["2026-10-30", { mark: "all" }, 1],
		] as const;
		expect(timeAxis({ columns, rows }, read)?.buckets.map((b) => b.label)).toEqual([
			"2026-10-30",
			"2026-11-03",
		]);
	});

	it("has none for an answer with no time bucket", () => {
		const columns = columnsOf("day").slice(1);
		expect(timeAxis({ columns, rows: [[3]] }, read)).toBeUndefined();
	});
});
