import { shareOf } from "../src/index";
import { fixture, team } from "./cases-derived";
import { type ConformanceCase, dec, int, q } from "./helpers";

/**
 * Shares under a time grain, on the ticket fixture of `cases-derived`: of the whole range
 * (`total`) or of each bucket (`bucket`).
 */
export const BUCKET_CASES: ConformanceCase[] = [
	{
		// By day, share of each day's tickets. 11-06: red t1, blue t4 (1 of 2 each = 50).
		// 11-07: red t2 (100). Days with no tickets are absent.
		name: "with a grain, a bucket share is of its own bucket",
		fixture,
		query: q("ticket", ["ticket.count"], {
			dimensions: [team],
			time: {
				dimension: "ticket.createdAt",
				grain: "day",
				range: { from: "2026-11-06T00:00:00Z", to: "2026-11-08T00:00:00Z" },
			},
			calc: [{ id: "c1", formula: shareOf("m1", "bucket") }],
		}),
		expect: {
			rows: [
				["2026-11-06", "blue", int(1), dec("50.000000")],
				["2026-11-06", "red", int(1), dec("50.000000")],
				["2026-11-07", "red", int(1), dec("100.000000")],
			],
		},
	},
	{
		// The same days with a share of the total: of all 3 tickets in the range, whatever the
		// day. Each row is 1 of 3 = 33.333333; the total row of 11-06 is 2 of 3 = 66.666667.
		name: "with a grain, a total share is of the whole range",
		fixture,
		query: q("ticket", ["ticket.count"], {
			dimensions: [team],
			time: {
				dimension: "ticket.createdAt",
				grain: "day",
				range: { from: "2026-11-06T00:00:00Z", to: "2026-11-08T00:00:00Z" },
			},
			calc: [{ id: "c1", formula: shareOf("m1") }],
			total: true,
		}),
		expect: {
			rows: [
				["2026-11-06", "blue", int(1), dec("33.333333")],
				["2026-11-06", "red", int(1), dec("33.333333")],
				["2026-11-07", "red", int(1), dec("33.333333")],
			],
			totals: [
				["2026-11-06", int(2), dec("66.666667")],
				["2026-11-07", int(1), dec("33.333333")],
			],
		},
	},
];
