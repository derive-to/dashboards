import { PGlite } from "@electric-sql/pglite";
import { afterAll, describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { OWNER, q } from "../conformance/helpers";
import { session } from "../conformance/pglite";
import { memorySource } from "../src/conformance/index";
import { planAccess } from "../src/engine/access";
import { assertPlan, customReader, readQuery, runQuery } from "../src/engine/index";
import { evaluate } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";

/**
 * Tenancy is opt-in, but once a model has tenant keys a source tied to none of them is never
 * read: a model that skipped `defineModel` and left one binding out is refused by the engine
 * (Postgres and a custom source), by the oracle, and by the plan check on its own. Each source
 * of the Derive model in turn loses its binding.
 */
const NOW = new Date("2026-11-13T00:00:00Z");
const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const context = { signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY };
const query = q("job", ["job.count"]);
const db = new PGlite();
afterAll(() => db.close());

type Model = Parameters<typeof runQuery>[0]["model"];

function untied(source: string): Model {
	const sources: Model["sources"] = deriveModel.sources;
	const { tenant: _tenant, ...def } = sources[source] ?? {
		in: "main",
		key: [],
		measures: {},
		dimensions: {},
	};
	return { ...deriveModel, sources: { ...sources, [source]: def } };
}

describe("a keyed model with a source tied to no tenant key", () => {
	for (const source of Object.keys(deriveModel.sources)) {
		it(`is refused everywhere when "${source}" loses its binding`, async () => {
			const model = untied(source);
			const input = { model, query, principal: OWNER, now: NOW, calendar };
			await expect(runQuery(input, session(db))).rejects.toMatchObject({ code: "PLAN_ASSERTION" });
			const custom = customReader(memorySource(DERIVE_ROWS), context);
			await expect(readQuery(input, custom)).rejects.toMatchObject({ code: "PLAN_ASSERTION" });
			expect(() => evaluate({ ...input, data: DERIVE_ROWS })).toThrow(/not tied to the model/u);
			// The plan the planner built for the sound model, checked against the untied one.
			const plan = planAccess(
				{ model: deriveModel, principal: OWNER, locks: [], required: [] },
				source,
			);
			const ctx = { principal: OWNER, expectedLocks: [], expectedRequired: [] };
			expect(() => {
				assertPlan(plan, model, ctx, [source]);
			}).toThrow(/tenant of/u);
		});
	}
});
