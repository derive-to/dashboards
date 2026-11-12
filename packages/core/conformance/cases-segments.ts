import { shareOf } from "../src/index";
import { fixture, priority, team, thisWeek } from "./cases-derived";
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
			calc: [{ as: "c1", formula: shareOf("m1") }],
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
			dimensions: [{ ...priority, limit: 1, other: true }],
			time: thisWeek,
			calc: [{ as: "c1", formula: shareOf("m1") }],
		}),
		expect: {
			rows: [["high", int(3), dec("42.857143")]],
			segmentOther: [[null, int(4), dec("57.142857")]],
		},
	},
];
