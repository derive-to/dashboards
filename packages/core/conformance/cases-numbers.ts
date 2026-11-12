import { defineModel } from "../src/index";
import type { DataRow } from "../src/oracle/index";
import { by, type ConformanceCase, dec, int, q } from "./helpers";

/**
 * Exact numbers whose storage can hold a value that is not one. A Postgres `numeric` column
 * accepts NaN; every engine refuses a query whose filtered rows hold one, wherever it falls,
 * and answers normally when the NaN is in a row the viewer cannot reach.
 */
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		line: {
			table: "line",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: {
				rules: [
					{ when: { roles: ["owner"] }, allow: "all" },
					{ allow: { column: "owner", op: "equals", viewer: "id" } },
				],
			},
			measures: {
				count: { kind: "count", merge: "sum" },
				amount: {
					kind: "sum",
					of: "amount",
					numeric: { scale: 2, stored: "decimal" },
					merge: "sum",
				},
				gross: {
					kind: "sum",
					of: { op: "+", args: [{ col: "amount" }, { col: "fee" }] },
					numeric: { scale: 2, stored: "decimal" },
					merge: "sum",
				},
				fee: { kind: "sum", of: "fee", numeric: { scale: 2, stored: "decimal" }, merge: "sum" },
			},
			dimensions: { team: { kind: "string", column: "team", collation: "binary" } },
		},
	},
});

const rows: DataRow[] = [
	{ id: "a", org_id: "o1", owner: "u1", team: "red", amount: "10.00", fee: "1.00" },
	{ id: "b", org_id: "o1", owner: "u1", team: "red", amount: "5.50", fee: "0.50" },
	{ id: "c", org_id: "o1", owner: "u1", team: "blue", amount: "2.00", fee: "NaN" },
	{ id: "d", org_id: "o1", owner: "u3", team: "green", amount: "NaN", fee: "0.00" },
	{ id: "e", org_id: "o2", owner: "u9", team: "red", amount: "NaN", fee: "NaN" },
];
const fixture = { model, data: { line: rows } };
const member = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" }, roles: [] } };

export const NUMBER_CASES: ConformanceCase[] = [
	{
		// The owner reads row d, whose amount is NaN: refused, though d's group is only one of three.
		name: "a NaN in a returned group is refused",
		fixture,
		query: q("line", ["line.amount"], by("line.team")),
		expect: { error: "NUMERIC_STORAGE" },
	},
	{
		// Top 1 by amount ascending keeps blue (2.00); green (NaN) would be discarded. Still refused.
		name: "a NaN in a group the limit discards is refused",
		fixture,
		query: q("line", ["line.amount"], {
			...by("line.team"),
			limit: 1,
			order: [{ by: "m1", dir: "asc" }],
		}),
		expect: { error: "NUMERIC_STORAGE" },
	},
	{
		// Row c's fee is NaN, so gross (amount + fee) is refused for a member who reads row c.
		name: "a NaN behind an expression is refused",
		fixture,
		principal: member,
		query: q("line", ["line.gross"]),
		expect: { error: "NUMERIC_STORAGE" },
	},
	{
		// The member reads rows a, b and c; d and e are hidden. Amounts 10.00 + 5.50 + 2.00 = 17.50.
		name: "a NaN in a row the policy hides is not seen",
		fixture,
		principal: member,
		query: q("line", ["line.amount", "line.count"]),
		expect: { rows: [[dec("17.50"), int(3)]] },
	},
	{
		// Row c's NaN fee is outside the filter to red, so the fee is read normally: 1.00 + 0.50.
		name: "a NaN outside the filtered rows is not seen",
		fixture,
		query: q("line", ["line.fee"], {
			filters: { member: "line.team", op: "equals", values: ["red"] },
		}),
		expect: { rows: [[dec("1.50")]] },
	},
];
