import { describe, expect, it } from "vitest";
import { CASES } from "../conformance/cases";
import { ZONE_CASES } from "../conformance/cases-zones";
import { parseWireQuery } from "../src/query/schema";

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
			measures: [{ as: "m1", measure: "job.count" }],
		};
		const refused: [unknown, (string | number)[]][] = [
			[{ ...base, measures: [] }, ["measures"]],
			[{ ...base, limt: 5 }, []],
			[{ ...base, measures: [{ as: "x1", measure: "job.count" }] }, ["measures", 0, "as"]],
			[{ ...base, filters: { member: "job.status", op: "like", values: ["a"] } }, ["filters"]],
			[
				{
					...base,
					time: { dimension: "job.createdAt", range: { from: "yesterday", to: "2026-01-01" } },
				},
				["time", "range", "from"],
			],
			[{ ...base, timezone: "Mars/Olympus" }, ["timezone"]],
			[{ ...base, limit: -1 }, ["limit"]],
		];
		for (const [input, path] of refused) {
			expect(parseWireQuery(input)).toMatchObject({
				ok: false,
				issues: [expect.objectContaining({ code: "QUERY_INVALID", path })],
			});
		}
	});
});
