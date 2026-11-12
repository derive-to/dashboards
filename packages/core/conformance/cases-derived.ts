import { defineModel } from "../src/index";
import type { DataRow } from "../src/oracle/index";
import { type ConformanceCase, dec, int, q } from "./helpers";

/**
 * Calcs with a function (share, change) and dimensions with a limit of their own (segments).
 *
 * The current period is 2026-11-05 to 2026-11-11 (now). Its seven tickets:
 *
 *   t1 red   high  10.00   t4 blue  high  20.00   t6 green high  2.00
 *   t2 red   low    5.00   t5 blue  mid    4.00   t7 green (none) 1.00
 *   t3 red   low    5.00
 *
 * The previous period, 2026-10-30 to 2026-11-05: p1 red high 4.00, p2 blue high 10.00,
 * p3 blue low 10.00. Green had none. x1 is another workspace's and never counts.
 */
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		ticket: {
			table: "ticket",
			in: "main",
			key: ["id"],
			time: "createdAt",
			tenant: { columns: { org: "org_id" } },
			policy: { rules: [{ allow: "all" }] },
			measures: {
				count: { kind: "count", merge: "sum" },
				amount: {
					kind: "sum",
					of: "amount",
					numeric: { scale: 2, stored: "decimal" },
					merge: "sum",
				},
			},
			dimensions: {
				team: { kind: "string", column: "team", collation: "binary" },
				priority: { kind: "string", column: "priority", collation: "binary" },
				createdAt: { kind: "time", column: "created_at", storage: "text_parseable" },
			},
		},
	},
});

const t = (id: string, team: string, priority: string | null, amount: string, day: string) => ({
	id,
	org_id: id.startsWith("x") ? "o2" : "o1",
	team,
	priority,
	amount,
	created_at: `2026-${day}T12:00:00Z`,
});

const rows: DataRow[] = [
	t("t1", "red", "high", "10.00", "11-06"),
	t("t2", "red", "low", "5.00", "11-07"),
	t("t3", "red", "low", "5.00", "11-08"),
	t("t4", "blue", "high", "20.00", "11-06"),
	t("t5", "blue", "mid", "4.00", "11-09"),
	t("t6", "green", "high", "2.00", "11-10"),
	t("t7", "green", null, "1.00", "11-10"),
	t("p1", "red", "high", "4.00", "11-01"),
	t("p2", "blue", "high", "10.00", "11-02"),
	t("p3", "blue", "low", "10.00", "11-03"),
	t("x1", "red", "high", "99.00", "11-06"),
];
const fixture = { model, data: { ticket: rows } };

const thisWeek = {
	dimension: "ticket.createdAt",
	range: { from: "2026-11-05T00:00:00Z", to: "2026-11-11T00:00:00Z" },
};
const team = { as: "d1" as const, member: "ticket.team" };
const priority = { as: "d2" as const, member: "ticket.priority" };
const previousRange = { from: "2026-10-30T00:00:00.000000Z", to: "2026-11-05T00:00:00.000000Z" };

export const DERIVED_CASES: ConformanceCase[] = [
	{
		// Counts: red 3, blue 2, green 2 of 7. Share = count / 7 × 100, six places:
		// 300/7 = 42.857143, 200/7 = 28.571429. Top 2 by share keeps red, then blue (blue and
		// green tie; blue's key is first). Other is green, still 2/7 of every row; totals 100.
		name: "a share is of every group, whatever the limit keeps",
		fixture,
		query: q("ticket", ["ticket.count"], {
			dimensions: [team],
			time: thisWeek,
			calc: [{ as: "c1", formula: { ref: "m1" }, fn: "share" }],
			order: [{ by: "c1", dir: "desc" }],
			limit: 2,
			other: true,
			total: true,
		}),
		expect: {
			rows: [
				["red", int(3), dec("42.857143")],
				["blue", int(2), dec("28.571429")],
			],
			other: [[int(2), dec("28.571429")]],
			totals: [[int(7), dec("100.000000")]],
		},
	},
	{
		// Amount now: red 20.00, blue 24.00, green 3.00; before: red 4.00, blue 20.00.
		// Change = (now − then) / |then| × 100: red 400, blue 20; green had nothing, so none.
		// The comparison rows have no change of their own, so they rank by key.
		name: "a change ranks every group by its own comparison period",
		fixture,
		query: q("ticket", ["ticket.amount"], {
			dimensions: [team],
			time: { ...thisWeek, compare: "previous_period" },
			calc: [{ as: "c1", formula: { ref: "m1" }, fn: "change" }],
			order: [{ by: "c1", dir: "desc" }],
		}),
		expect: {
			rows: [
				["red", dec("20.00"), dec("400.000000")],
				["blue", dec("24.00"), dec("20.000000")],
				["green", dec("3.00"), null],
			],
			compare: {
				rows: [
					["blue", dec("20.00"), null],
					["red", dec("4.00"), null],
				],
				range: previousRange,
			},
		},
	},
	{
		// The top 1 by change is red, though blue has the most amount.
		name: "the top group by change",
		fixture,
		query: q("ticket", ["ticket.amount"], {
			dimensions: [team],
			time: { ...thisWeek, compare: "previous_period" },
			calc: [{ as: "c1", formula: { ref: "m1" }, fn: "change" }],
			order: [{ by: "c1", dir: "desc" }],
			limit: 1,
		}),
		expect: {
			rows: [["red", dec("20.00"), dec("400.000000")]],
			compare: { rows: [["red", dec("4.00"), null]], range: previousRange },
		},
	},
	{
		// A percent changes in points. Amount per ticket: now 47.00 / 7, before 24.00 / 3 = 8.
		// 47/7 − 8 = −9/7 = −1.285714 points.
		name: "a percent changes in points",
		fixture,
		query: q("ticket", ["ticket.count", "ticket.amount"], {
			time: { ...thisWeek, compare: "previous_period" },
			calc: [
				{
					as: "c1",
					formula: { op: "/", args: [{ ref: "m2" }, { ref: "m1" }] },
					fn: "change",
					format: "percent",
				},
			],
		}),
		expect: {
			rows: [[int(7), dec("47.00"), dec("-1.285714")]],
			compare: { rows: [[int(3), dec("24.00"), null]], range: previousRange },
		},
	},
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
		// Low counts first. Priorities: mid 1 and none 1 tie, mid's key first: the top 2 are mid
		// and none. Teams: blue 2, green 2, red 3: the top 2 are blue and green. Rows: blue mid
		// (t5) and green with no priority (t7). A kept null is kept.
		name: "a segment can keep the empty value",
		fixture,
		query: q("ticket", ["ticket.count"], {
			dimensions: [
				{ ...team, limit: 2 },
				{ ...priority, limit: 2 },
			],
			time: thisWeek,
			order: [{ by: "m1", dir: "asc" }],
		}),
		expect: {
			rows: [
				["blue", "mid", int(1)],
				["green", null, int(1)],
			],
		},
	},
	{
		// By day, share of each day's tickets. 11-06: red t1, blue t4 (1 of 2 each = 50).
		// 11-07: red t2 (100). 11-10: green t6, t7 (100). Days with no tickets are absent.
		name: "with a grain, a share is of its own bucket",
		fixture,
		query: q("ticket", ["ticket.count"], {
			dimensions: [team],
			time: {
				dimension: "ticket.createdAt",
				grain: "day",
				range: { from: "2026-11-06T00:00:00Z", to: "2026-11-08T00:00:00Z" },
			},
			calc: [{ as: "c1", formula: { ref: "m1" }, fn: "share" }],
		}),
		expect: {
			rows: [
				["2026-11-06", "blue", int(1), dec("50.000000")],
				["2026-11-06", "red", int(1), dec("50.000000")],
				["2026-11-07", "red", int(1), dec("100.000000")],
			],
		},
	},
];
