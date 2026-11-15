import { describe, expect, it } from "vitest";
import { CASES } from "../conformance/cases";
import { ZONE_CASES } from "../conformance/cases-zones";
import { positional } from "../src/schema/aliases";
import { parseWireQuery } from "../src/schema/query";

describe("the query schema", () => {
	it("accepts every conformance query unchanged", () => {
		for (const c of [...CASES, ...ZONE_CASES]) {
			expect(parseWireQuery(c.query)).toEqual({ ok: true, query: c.query });
		}
	});

	it("refuses what a client should never send, saying where", () => {
		const base = {
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m1", measure: "job.count" }],
		};
		const refused: [unknown, (string | number)[]][] = [
			[{ ...base, measures: [] }, ["measures"]],
			[{ ...base, limt: 5 }, []],
			[{ ...base, measures: [{ id: "x1", measure: "job.count" }] }, ["measures", 0, "id"]],
			[{ ...base, filters: { member: "job.status", op: "like", values: ["a"] } }, ["filters"]],
			[
				{
					...base,
					time: { dimension: "job.createdAt", range: { from: "yesterday", to: "2026-01-01" } },
				},
				["time", "range", "from"],
			],
			[{ ...base, limit: -1 }, ["limit"]],
			[
				{
					...base,
					dimensions: [
						{ id: "d1", member: "job.status" },
						{ id: "d1", member: "job.kind" },
					],
				},
				["dimensions", 1, "id"],
			],
			[
				{
					...base,
					dimensions: [{ id: "d1", member: "job.status" }],
					order: [{ by: "d0", dir: "asc" }],
				},
				["order", 0, "by"],
			],
			[{ ...base, order: [{ by: "d1", dir: "asc" }] }, ["order", 0, "by"]],
			[{ ...base, calc: [{ id: "c1", formula: { ref: "m2" } }] }, ["calc", 0, "formula", "ref"]],
		];
		for (const [input, path] of refused) {
			expect(parseWireQuery(input)).toMatchObject({
				ok: false,
				issues: [expect.objectContaining({ code: "QUERY_INVALID", path })],
			});
		}
	});

	it("keeps a query's own ids, and reads them as positions, references following", () => {
		const query = {
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m0", measure: "job.count" }],
			dimensions: [{ id: "d0", member: "job.status" }],
			calc: [{ id: "c0", formula: { ref: "m0", of: "total" } }],
			order: [{ by: "d0", dir: "asc" }],
		} as const;
		expect(parseWireQuery(query)).toEqual({ ok: true, query });
		expect(positional(query)).toMatchObject({
			measures: [{ id: "m1" }],
			dimensions: [{ id: "d1" }],
			calc: [{ id: "c1", formula: { ref: "m1", of: "total" } }],
			order: [{ by: "d1", dir: "asc" }],
		});
	});
});
