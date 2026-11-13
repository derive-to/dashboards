import { describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { OWNER } from "../conformance/helpers";
import { tablesOf } from "../src/conformance/dataset";
import { memorySource } from "../src/conformance/memory/source";
import { type CustomSource, customReader, type GroupedRead, readQuery } from "../src/engine/index";
import type { Model, SourceDef, WireQuery } from "../src/index";
import { deriveModel } from "../test/fixtures/derive-model";

/** A source of the host's own sql reaches a custom source as that sql, never as a table. */

const NOW = new Date(Date.UTC(2026, 10, 11));
const UTC = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;

/** A source read through sql instead of its table. */
function throughSql(name: "job" | "agent", sql: string): SourceDef {
	const { table: _table, schema: _schema, ...rest }: SourceDef = deriveModel.sources[name];
	return { ...rest, sql };
}

describe("a source of the host's own sql, through a custom source", () => {
	it("reaches a custom source as its sql, in the request's source and in a join to it", async () => {
		const both: Model = {
			...deriveModel,
			sources: {
				...deriveModel.sources,
				job: throughSql("job", "SELECT * FROM job"),
				agent: throughSql("agent", "SELECT * FROM agent"),
			},
		};
		const asked: GroupedRead[] = [];
		const reference = memorySource(tablesOf(both, DERIVE_ROWS));
		const source: CustomSource = {
			...reference,
			answer: (request, context) => {
				asked.push(request);
				return reference.answer(request, context);
			},
		};
		const q: WireQuery = {
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m1", measure: "job.count" }],
			dimensions: [{ id: "d1", member: "job.agent.name" }],
		};
		const context = { signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY };
		const input = {
			model: both,
			data: DERIVE_ROWS,
			query: q,
			principal: OWNER,
			now: NOW,
			calendar: UTC,
		};
		await readQuery(input, customReader(source, context));
		expect(asked.length).toBeGreaterThan(0);
		for (const request of asked)
			expect(request.source).toEqual({ name: "job", sql: "SELECT * FROM job" });
		expect(JSON.stringify(asked)).toContain('"sql":"SELECT * FROM agent"');
	});
});
