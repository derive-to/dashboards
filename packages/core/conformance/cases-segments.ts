import { changeOf, shareOf } from "../src/index";
import { fixture, previousRange, priority, team, thisWeek } from "./cases-derived";
import { type ConformanceCase, dec, int, q } from "./helpers";

/**
 * Dimensions with a limit of their own (a chart's segments), on the ticket fixture of
 * `cases-derived`. Each dimension's values are ranked alone over the whole range.
 */
export const SEGMENT_CASES: ConformanceCase[] = [
	{
		// Teams ranked alone by count: red 3, blue 2, green 2, so the top 2 are red and blue.
		// Priorities alone: high 3, low 2, mid 1, none 1, so the top 1 is high. The rows are
		// red and blue tickets that are high: t1, t4. Every other priority of red and blue is
		// Other: red t2, t3; blue t5. Green is in neither.
		name: "segments keep each dimension's own top values, and the rest as Other",
		fixture,
		query: q("ticket", ["ticket.count"], {
			dimensions: [
				{ ...team, limit: 2 },
				{ ...priority, limit: 1, other: true },
			],
			time: thisWeek,
		}),
		expect: {
			rows: [
				["blue", "high", int(1)],
				["red", "high", int(1)],
			],
			segmentOther: [
				["blue", null, int(1)],
				["red", null, int(2)],
			],
		},
	},
	{
		// Each ranks by low counts first. Priorities: mid 1 and none 1 tie, mid's key first: the
		// top 2 are mid and none. Teams: blue 2, green 2, red 3: the top 2 are blue and green.
		// Rows: blue mid (t5) and green with no priority (t7). A kept null is kept.
		name: "a segment can keep the empty value",
		fixture,
		query: q("ticket", ["ticket.count"], {
			dimensions: [
				{ ...team, limit: 2, rankBy: { by: "m1", dir: "asc" } },
				{ ...priority, limit: 2, rankBy: { by: "m1", dir: "asc" } },
			],
			time: thisWeek,
		}),
		expect: {
			rows: [
				["blue", "mid", int(1)],
				["green", null, int(1)],
			],
		},
	},
	{
		// Teams by amount: blue 24.00, red 20.00, green 3.00, so the top 1 is blue, though red
		// has the most tickets and the rows are ordered by count.
		name: "a dimension ranks by its own measure, apart from the row order",
		fixture,
		query: q("ticket", ["ticket.count", "ticket.amount"], {
			dimensions: [{ ...team, limit: 1, rankBy: { by: "m2", dir: "desc" } }],
			time: thisWeek,
			order: [{ by: "m1", dir: "desc" }],
		}),
		expect: { rows: [["blue", int(2), dec("24.00")]] },
	},
	{
		// The same cuts as above, with a share and the total. A limit never changes a total or a
		// share: both are over all 7 tickets, green and every priority included. 1/7 × 100 =
		// 14.285714, 2/7 × 100 = 28.571429. Other is blue t5 and red t2, t3.
		name: "a dimension's limit never changes a total or a share",
		fixture,
		query: q("ticket", ["ticket.count"], {
			dimensions: [
				{ ...team, limit: 2 },
				{ ...priority, limit: 1, other: true },
			],
			time: thisWeek,
			calc: [{ id: "c1", formula: shareOf("m1") }],
			total: true,
		}),
		expect: {
			rows: [
				["blue", "high", int(1), dec("14.285714")],
				["red", "high", int(1), dec("14.285714")],
			],
			segmentOther: [
				["blue", null, int(1), dec("14.285714")],
				["red", null, int(2), dec("28.571429")],
			],
			totals: [[int(7), dec("100.000000")]],
		},
	},
	{
		// One dimension, so its Other has no dimension left: one row. Priorities by count: high
		// 3 of 7 is kept; low 2, mid 1 and none 1 are Other, 4 of 7. 3/7 × 100 = 42.857143,
		// 4/7 × 100 = 57.142857.
		name: "a lone dimension's Other is one row, its share of every row",
		fixture,
		query: q("ticket", ["ticket.count"], {
			dimensions: [{ ...priority, id: "d1", limit: 1, other: true }],
			time: thisWeek,
			calc: [{ id: "c1", formula: shareOf("m1") }],
		}),
		expect: {
			rows: [["high", int(3), dec("42.857143")]],
			segmentOther: [[null, int(4), dec("57.142857")]],
		},
	},
	{
		// A comparison under cuts. Teams by amount: blue 24.00, red 20.00, green 3.00: keep blue
		// and red. Priorities by amount: high 32.00, low 10.00, mid 4.00, none 1.00: keep high.
		// Now: blue high t4 20.00, red high t1 10.00; Other: blue t5 4.00, red t2 + t3 10.00.
		// Before (10-30 to 11-05): blue high p2 10.00, blue low p3 10.00, red high p1 4.00.
		// Change = (now − then) / |then| × 100: blue high 100, red high 150; blue Other
		// (4 − 10) / 10 = −60; red had no Other before, so none. The total is every row, cut or
		// not: 47.00 now, 24.00 before, (47 − 24) / 24 = 95.833333. The comparison holds the same
		// rows a period back, its own Other included; its rows read no earlier period.
		name: "a comparison keeps the cuts, and its totals are every row",
		fixture,
		query: q("ticket", ["ticket.amount"], {
			dimensions: [
				{ ...team, limit: 2 },
				{ ...priority, limit: 1, other: true },
			],
			time: { ...thisWeek, compare: "previous_period" },
			calc: [{ id: "c1", formula: changeOf("m1") }],
			total: true,
		}),
		expect: {
			rows: [
				["blue", "high", dec("20.00"), dec("100.000000")],
				["red", "high", dec("10.00"), dec("150.000000")],
			],
			segmentOther: [
				["blue", null, dec("4.00"), dec("-60.000000")],
				["red", null, dec("10.00"), null],
			],
			totals: [[dec("47.00"), dec("95.833333")]],
			compare: {
				rows: [
					["blue", "high", dec("10.00"), null],
					["red", "high", dec("4.00"), null],
				],
				segmentOther: [["blue", null, dec("10.00"), null]],
				totals: [[dec("24.00"), null]],
				range: previousRange,
			},
		},
	},
	{
		// Four priorities this week (high 3, low 2, mid 1, none 1) and a limit of 4: nothing is
		// left out, so there is no Other row, not one of zero.
		name: "a limit that keeps every value has no Other",
		fixture,
		query: q("ticket", ["ticket.count"], {
			dimensions: [{ ...priority, id: "d1", limit: 4, other: true }],
			time: thisWeek,
		}),
		expect: {
			rows: [
				["high", int(3)],
				["low", int(2)],
				["mid", int(1)],
				[null, int(1)],
			],
		},
	},
];
