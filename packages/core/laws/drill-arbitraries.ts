import * as fc from "fast-check";
import { defineModel, type Principal, type WireQuery } from "../src/index";
import { drillModel } from "../src/query/drill/internal";

/**
 * The list is the number: for every row of an answer (a group of text, text without case, a
 * number, a bucket, no value, a time point, Other of a limit or of a field's own limit, and a
 * total), the drill into each line lists exactly as many items as the line counts (its own
 * filter and `where` applied, a ratio's denominator's), and its Breakdown's total is the row's
 * own value of every line that adds up.
 */

/** The model, viewer, clock and generators the drill law draws from. */
export const model = drillModel(
	defineModel({
		version: 1,
		sources: {
			team: {
				table: "team",
				in: "main",
				key: ["id"],
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: { name: { kind: "string", column: "name", collation: "binary" } },
			},
			item: {
				table: "item",
				in: "main",
				key: ["id"],
				time: "at",
				joins: { team: { to: "team", on: [["team_id", "id"]], relationship: "many_to_one" } },
				measures: {
					count: { kind: "count", merge: "sum" },
					amount: {
						kind: "sum",
						of: "amount",
						numeric: { scale: 0, stored: "minor_units" },
						merge: "sum",
					},
					big: {
						kind: "count",
						where: { member: "item.n", op: "gt", values: [1] },
						merge: "sum",
					},
					open: {
						kind: "count",
						where: { member: "item.s", op: "notEquals", values: ["c"] },
						merge: "sum",
					},
					rate: { kind: "ratio", numerator: "big", denominator: "open", merge: "none" },
				},
				dimensions: {
					s: { kind: "string", column: "s", collation: "binary" },
					c: { kind: "string", column: "c", collation: "ci" },
					n: { kind: "number", column: "n" },
					size: {
						kind: "bucket",
						of: "amount",
						edges: [10, 100],
						labels: ["small", "medium", "large"],
					},
					at: { kind: "time", column: "at", storage: "text_parseable" },
				},
			},
		},
	}),
);

export const principal: Principal = { channel: "user", viewer: { id: "u1" } };
export const calendar = { timezone: "UTC", weekStart: 1 as const, fiscalYearStartMonth: 1 };
export const NOW = new Date(Date.UTC(2026, 10, 11));
export const clock = { now: NOW, calendar, quantumSeconds: 60 };

export const rowArb = fc.record({
	s: fc.constantFrom("a", "b", "c", null),
	c: fc.constantFrom("x", "X", "y", null),
	n: fc.constantFrom(1, 2, 3, null),
	amount: fc.constantFrom(0, 5, 50, 500, null),
	team_id: fc.constantFrom("t1", "t2", "t9", null),
	day: fc.integer({ min: 1, max: 9 }),
});

export const DIMS = ["item.s", "item.c", "item.n", "item.size", "item.team.name"];

export const queryArb = fc
	.record({
		dims: fc.subarray(DIMS, { maxLength: 2 }),
		grain: fc.boolean(),
		cut: fc.constantFrom("none", "limit", "segment"),
		filtered: fc.boolean(),
	})
	.map(
		(r): WireQuery => ({
			kind: "aggregate",
			source: "item",
			measures: [
				{ id: "m1", measure: "item.count" },
				{ id: "m2", measure: "item.amount" },
				{ id: "m3", measure: "item.big" },
				{ id: "m4", measure: "item.open" },
				{ id: "m5", measure: "item.rate" },
			],
			dimensions: r.dims.map((member, i) => ({
				id: `d${i + 1}` as const,
				member,
				...(r.cut === "segment" && i === 0 ? { limit: 1, other: true } : {}),
			})),
			time: {
				dimension: "item.at",
				range: { from: "2026-11-02", to: "2026-11-08" },
				...(r.grain ? { grain: "day" as const } : {}),
			},
			...(r.filtered ? { filters: { member: "item.n", op: "notEquals", values: [3] } } : {}),
			...(r.cut === "limit" ? { limit: 1, other: true } : {}),
			total: true,
		}),
	);
