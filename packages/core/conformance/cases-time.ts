import { by, type ConformanceCase, dec, int, q } from "./helpers";

const range = (from: string, to: string) => ({ from: `${from}T00:00:00Z`, to: `${to}T00:00:00Z` });
const job = (grain: "day" | "week" | "month" | undefined, from: string, to: string) => ({
	dimension: "job.createdAt",
	...(grain === undefined ? {} : { grain }),
	range: range(from, to),
});

/** Time: buckets, zones of the week and year, relative ranges, zero fill and comparisons. Now is 2026-11-11. */
export const TIME_CASES: readonly ConformanceCase[] = [
	// 2026-11-01 is a Sunday, so with weeks starting Monday it is in the week of 10-26.
	{
		name: "weeks start on the calendar's week start",
		query: q("job", ["job.count"], { time: job("week", "2026-10-26", "2026-11-09") }),
		expect: {
			rows: [
				["2026-10-26", int(1)],
				["2026-11-02", int(3)],
			],
		},
	},
	{
		name: "month buckets",
		query: q("job", ["job.count"], { time: job("month", "2026-10-01", "2026-12-01") }),
		expect: { rows: [["2026-11-01", int(4)]] },
	},
	// [10-28, 11-11): all four visible jobs.
	{
		name: "last 14 complete days",
		query: q("job", ["job.count"], {
			time: { dimension: "job.createdAt", range: { last: 14, unit: "day", includeCurrent: false } },
		}),
		expect: { rows: [[int(4)]] },
	},
	// [11-11, now): nothing yet.
	{
		name: "today so far",
		query: q("job", ["job.count"], {
			time: { dimension: "job.createdAt", range: { last: 1, unit: "day", includeCurrent: true } },
		}),
		expect: { rows: [[int(0)]] },
	},
	{
		name: "zero fill adds empty buckets",
		query: q("job", ["job.count"], { time: job("day", "2026-10-31", "2026-11-05"), fill: "zero" }),
		expect: {
			rows: [
				["2026-10-31", int(0)],
				["2026-11-01", int(1)],
				["2026-11-02", int(1)],
				["2026-11-03", int(2)],
				["2026-11-04", int(0)],
			],
		},
	},
	{
		name: "zero fill gives an exact sum its scale",
		query: q("job", ["job.spend"], { time: job("day", "2026-11-04", "2026-11-06"), fill: "zero" }),
		expect: {
			rows: [
				["2026-11-04", dec("0.000000")],
				["2026-11-05", dec("0.000000")],
			],
		},
	},
	// done: j1 (11-01), j2 (11-02), j6 (11-03). failed: j4 (11-03).
	{
		name: "zero fill covers every group in every bucket",
		query: q("job", ["job.count"], {
			...by("job.status"),
			time: job("day", "2026-11-01", "2026-11-04"),
			fill: "zero",
		}),
		expect: {
			rows: [
				["2026-11-01", "done", int(1)],
				["2026-11-01", "failed", int(0)],
				["2026-11-02", "done", int(1)],
				["2026-11-02", "failed", int(0)],
				["2026-11-03", "done", int(1)],
				["2026-11-03", "failed", int(1)],
			],
		},
	},
	{
		name: "zero fill leaves a median empty",
		query: q("job", ["job.durationP50"], {
			time: job("day", "2026-11-04", "2026-11-05"),
			fill: "zero",
		}),
		expect: { rows: [["2026-11-04", null]] },
	},
	{
		name: "totals per bucket",
		query: q("job", ["job.count"], {
			...by("job.status"),
			time: job("day", "2026-11-01", "2026-11-04"),
			total: true,
		}),
		expect: {
			rows: [
				["2026-11-01", "done", int(1)],
				["2026-11-02", "done", int(1)],
				["2026-11-03", "done", int(1)],
				["2026-11-03", "failed", int(1)],
			],
			totals: [
				["2026-11-01", int(1)],
				["2026-11-02", int(1)],
				["2026-11-03", int(2)],
			],
		},
	},
	// Two days [11-02, 11-04) compare with [10-31, 11-02): j1 on 11-01.
	{
		name: "previous period of a range with a grain",
		query: q("job", ["job.count"], {
			time: { ...job("day", "2026-11-02", "2026-11-04"), compare: "previous_period" },
		}),
		expect: {
			rows: [
				["2026-11-02", int(1)],
				["2026-11-03", int(2)],
			],
			compare: {
				rows: [["2026-11-01", int(1)]],
				range: { from: "2026-10-31T00:00:00.000000Z", to: "2026-11-02T00:00:00.000000Z" },
			},
		},
	},
	{
		name: "previous period with no grain has the same length",
		query: q("job", ["job.count"], {
			time: { ...job(undefined, "2026-11-02", "2026-11-04"), compare: "previous_period" },
		}),
		expect: {
			rows: [[int(3)]],
			compare: {
				rows: [[int(1)]],
				range: { from: "2026-10-31T00:00:00.000000Z", to: "2026-11-02T00:00:00.000000Z" },
			},
		},
	},
	{
		name: "previous year",
		query: q("job", ["job.count"], {
			time: { ...job(undefined, "2026-11-01", "2026-12-01"), compare: "previous_year" },
		}),
		expect: {
			rows: [[int(4)]],
			compare: {
				rows: [[int(0)]],
				range: { from: "2025-11-01T00:00:00.000000Z", to: "2025-12-01T00:00:00.000000Z" },
			},
		},
	},
	// Main: done (j2, j6) and failed (j4). Previous: done (j1) only; failed has no partner row.
	{
		name: "a comparison keeps only the main result's groups",
		query: q("job", ["job.count"], {
			...by("job.status"),
			time: { ...job(undefined, "2026-11-02", "2026-11-04"), compare: "previous_period" },
		}),
		expect: {
			rows: [
				["done", int(2)],
				["failed", int(1)],
			],
			compare: {
				rows: [["done", int(1)]],
				range: { from: "2026-10-31T00:00:00.000000Z", to: "2026-11-02T00:00:00.000000Z" },
			},
		},
	},
];
