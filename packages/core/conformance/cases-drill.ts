import { defineModel } from "../src/index";
import type { DataRow } from "../src/oracle/index";
import { drillModel } from "../src/query/drill/internal";
import { by, type ConformanceCase, dec, int, q } from "./helpers";

/**
 * The reads a drill sends, as plain queries: more `where` on the tile's own query, over the
 * model a drill reads (`drillModel`, with its `dd_` fields). A custom layer answers these.
 *
 * The deals of workspace o1 (x1 is o2's and never counts):
 *
 *   d1 ann  Won   east  acme   100.10    d6 bob  Lost  west  beta     0.20
 *   d2 ann  Won   west  beta    50.20    d7 cy   Won   east  (none)  (none)
 *   d3 ann  Lost  east  acme    20.30    d8 (none) Won west  acme     5.00
 *   d4 ann  Open  west  (none)   0.10    d9 dee  Open  east  gamma    0.30
 *   d5 bob  Won   east  gamma  200.40
 */
const base = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		deal: {
			table: "deal",
			in: "main",
			key: ["id"],
			time: "closedAt",
			tenant: { columns: { org: "org_id" } },
			policy: { rules: [{ allow: "all" }] },
			measures: {
				count: { kind: "count", merge: "sum" },
				won: {
					kind: "count",
					where: { member: "deal.stage", op: "equals", values: ["Won"] },
					merge: "sum",
				},
				closed: {
					kind: "count",
					where: { member: "deal.stage", op: "in", values: ["Won", "Lost"] },
					merge: "sum",
				},
				winRate: { kind: "ratio", numerator: "won", denominator: "closed", merge: "none" },
				amount: {
					kind: "sum",
					of: "amount",
					numeric: { scale: 2, stored: "decimal" },
					merge: "sum",
				},
				accounts: { kind: "count", distinct: "account", merge: "none" },
			},
			dimensions: {
				owner: { kind: "string", column: "owner", collation: "binary" },
				stage: { kind: "string", column: "stage", collation: "binary" },
				region: { kind: "string", column: "region", collation: "binary" },
				account: { kind: "string", column: "account", collation: "binary" },
				closedAt: { kind: "time", column: "closed_at", storage: "text_parseable" },
			},
		},
	},
});

const deal = (
	id: string,
	owner: string | null,
	stage: string,
	region: string,
	account: string | null,
	amount: string | null,
	day: string,
) => ({
	id,
	org_id: id.startsWith("x") ? "o2" : "o1",
	owner,
	stage,
	region,
	account,
	amount,
	closed_at: `2026-11-${day}T12:00:00Z`,
});

const rows: DataRow[] = [
	deal("d1", "ann", "Won", "east", "acme", "100.10", "02"),
	deal("d2", "ann", "Won", "west", "beta", "50.20", "03"),
	deal("d3", "ann", "Lost", "east", "acme", "20.30", "03"),
	deal("d4", "ann", "Open", "west", null, "0.10", "04"),
	deal("d5", "bob", "Won", "east", "gamma", "200.40", "04"),
	deal("d6", "bob", "Lost", "west", "beta", "0.20", "05"),
	deal("d7", "cy", "Won", "east", null, null, "05"),
	deal("d8", null, "Won", "west", "acme", "5.00", "06"),
	deal("d9", "dee", "Open", "east", "gamma", "0.30", "06"),
	deal("x1", "ann", "Won", "east", "acme", "999.00", "02"),
];
const fixture = { model: drillModel(base), data: { deal: rows } };

const ownerIs = (value: string) => ({
	member: "deal.owner",
	op: "equals" as const,
	values: [value],
});
const wonOnly = { member: "deal.stage", op: "equals" as const, values: ["Won"] };

export const DRILL_CASES: ConformanceCase[] = [
	{
		// A click on ann in "won by owner": the rows are ann's AND the measure's where (Won):
		// d1 and d2. The line's value (won) and the drill's own row count agree: 2 and 2.
		name: "drill: a measure's where is part of the population",
		fixture,
		query: q("deal", ["deal.won", "deal.dd_rows"], { filters: { all: [ownerIs("ann"), wonOnly] } }),
		expect: { rows: [[int(2), int(2)]] },
	},
	{
		// The same population broken down by region: d1 east, d2 west. Only groups with a row
		// in the population appear, so no region shows a zero.
		name: "drill: a Breakdown reads the population, not the line's own where",
		fixture,
		query: q("deal", ["deal.won"], {
			...by("deal.region"),
			filters: { all: [ownerIs("ann"), wonOnly] },
		}),
		expect: {
			rows: [
				["east", int(1)],
				["west", int(1)],
			],
		},
	},
	{
		// Counts by owner: ann 4, bob 2, cy 1, dee 1, no owner 1. A limit of 2 keeps ann and bob;
		// a click on Other sends "none of the kept groups": d7 (cy), d8 (no owner), d9 (dee).
		// The row with no owner is in Other: NOT (owner = ann) holds for it.
		name: "drill: Other is the rows in none of the kept groups, the empty value included",
		fixture,
		query: q("deal", ["deal.count"], {
			...by("deal.owner"),
			filters: { not: { any: [{ all: [ownerIs("ann")] }, { all: [ownerIs("bob")] }] } },
		}),
		expect: {
			rows: [
				["cy", int(1)],
				["dee", int(1)],
				[null, int(1)],
			],
		},
	},
	{
		// A kept set that holds the empty value names it "not set": Other of [no owner, ann] is
		// bob's d5 and d6, cy's d7 and dee's d9: 4 rows.
		name: "drill: a kept empty value is left out of Other",
		fixture,
		query: q("deal", ["deal.dd_rows"], {
			filters: {
				not: {
					any: [
						{ all: [{ member: "deal.owner", op: "notSet", values: [] }] },
						{ all: [ownerIs("ann")] },
					],
				},
			},
		}),
		expect: { rows: [[int(4)]] },
	},
	{
		// A ratio's Items are its denominator's rows (Won or Lost): d1, d2, d3, d5, d6, d7, d8.
		// The numerator flag (Won) is true for d1, d2, d5, d7, d8: 5 of 7, the ratio's own parts.
		name: "drill: a ratio's Items are its denominator's rows, flagged by its numerator",
		fixture,
		query: q("deal", ["deal.dd_rows"], {
			...by("deal.dd_flag_winRate"),
			filters: { member: "deal.stage", op: "in", values: ["Won", "Lost"] },
		}),
		expect: {
			rows: [
				[false, int(2)],
				[true, int(5)],
			],
		},
	},
	{
		// Distinct accounts: acme (d1, d3, d8), beta (d2, d6), gamma (d5, d9); d4 and d7 have
		// none and are skipped, as the distinct count skips them. Most rows first, then by value,
		// so beta and gamma (2 each) keep one order. The count of the line is 3, one per item.
		name: "drill: a distinct count's items are its values, without the empty one",
		fixture,
		query: q("deal", ["deal.dd_rows"], {
			dimensions: [{ id: "d1", member: "deal.dd_distinct_accounts" }],
			filters: { member: "deal.dd_distinct_accounts", op: "set", values: [] },
			order: [
				{ by: "m1", dir: "desc" },
				{ by: "d1", dir: "asc" },
			],
		}),
		expect: {
			rows: [
				["acme", int(3)],
				["beta", int(2)],
				["gamma", int(2)],
			],
		},
	},
	{
		// The first page of two of the same read: acme, then beta before gamma by value. The
		// page after starts past beta, so a tie at 2 never shows twice or not at all.
		name: "drill: distinct items page in one order, ties broken by value",
		fixture,
		query: q("deal", ["deal.dd_rows"], {
			dimensions: [{ id: "d1", member: "deal.dd_distinct_accounts" }],
			filters: { member: "deal.dd_distinct_accounts", op: "set", values: [] },
			order: [
				{ by: "m1", dir: "desc" },
				{ by: "d1", dir: "asc" },
			],
			limit: 2,
		}),
		expect: {
			rows: [
				["acme", int(3)],
				["beta", int(2)],
			],
		},
	},
	{
		// A sum's population is its rows with an amount (d7 has none): 8 rows. Exactly,
		// 100.10 + 50.20 + 20.30 + 0.10 + 200.40 + 0.20 + 5.00 + 0.30 = 376.60.
		name: "drill: a sum's population is the rows whose field is set, summed exactly",
		fixture,
		query: q("deal", ["deal.amount", "deal.dd_rows"], {
			filters: { member: "deal.dd_set_amount", op: "equals", values: [true] },
		}),
		expect: { rows: [[dec("376.60"), int(8)]] },
	},
	{
		// Ann's amounts 100.10 + 50.20 + 20.30 + 0.10 = 170.70; the least is 0.10, not negative,
		// so a share of her total may be shown.
		name: "drill: a sum's least value says whether a share may be shown",
		fixture,
		query: q("deal", ["deal.amount", "deal.dd_min_amount"], { filters: ownerIs("ann") }),
		expect: { rows: [[dec("170.70"), dec("0.10")]] },
	},
	{
		// Each item's value is its amount as stored: bob's d6 0.20 and d5 200.40, 200.60 in all.
		name: "drill: an item's value is its amount at full precision",
		fixture,
		query: q("deal", ["deal.amount"], { ...by("deal.dd_value_amount"), filters: ownerIs("bob") }),
		expect: {
			rows: [
				["0.20", dec("0.20")],
				["200.40", dec("200.40")],
			],
		},
	},
];
