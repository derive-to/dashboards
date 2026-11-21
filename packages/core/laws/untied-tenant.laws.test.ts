import { PGlite } from "@electric-sql/pglite";
import { afterAll, describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { OWNER, q } from "../conformance/helpers";
import { session } from "../conformance/pglite";
import { memorySource } from "../src/conformance/index";
import { planAccess } from "../src/engine/access";
import { assertPlan, customReader, readQuery, runQuery } from "../src/engine/index";
import { missingTenantKey } from "../src/index";
import { evaluate } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";

/**
 * Tenancy is opt-in, but once a model has tenant keys a source tied to none of them is never
 * read: a model that skipped `defineModel` and left one binding out is refused by the engine
 * (Postgres and a custom source), by the oracle, and by the plan check on its own. Each source
 * of the Derive model in turn loses its binding. A viewer whose tenant value is empty has none:
 * `missingTenantKey` says so, and every reader refuses it.
 */
const NOW = new Date("2026-11-13T00:00:00Z");
const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const context = { signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY };
/** A count, and the same by day with its whole: a fold is refused as its query is. */
const QUERIES = [
	q("job", ["job.count"]),
	{
		...q("job", ["job.count"]),
		time: {
			dimension: "job.createdAt",
			grain: "day" as const,
			range: { from: "2026-11-01T00:00:00Z", to: "2026-11-08T00:00:00Z" },
			whole: true as const,
		},
	},
];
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
			for (const query of QUERIES) {
				const input = { model, query, principal: OWNER, now: NOW, calendar };
				// oxlint-disable-next-line no-await-in-loop -- two queries, one after the other
				await expect(runQuery(input, session(db))).rejects.toMatchObject({
					code: "PLAN_ASSERTION",
				});
				const custom = customReader(memorySource(DERIVE_ROWS), context);
				// oxlint-disable-next-line no-await-in-loop -- two queries, one after the other
				await expect(readQuery(input, custom)).rejects.toMatchObject({ code: "PLAN_ASSERTION" });
				expect(() => evaluate({ ...input, data: DERIVE_ROWS })).toThrow(/not tied to the model/u);
			}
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

describe("a viewer whose tenant value is empty", () => {
	it("has no value for that key, and is refused everywhere", async () => {
		expect(missingTenantKey(deriveModel, { org: "" })).toBe("org");
		expect(missingTenantKey(deriveModel, {})).toBe("org");
		expect(missingTenantKey(deriveModel, { org: "o1" })).toBeUndefined();
		const principal = {
			channel: "user",
			viewer: { id: "u1", tenant: { org: "" }, roles: [] },
		} as const;
		const [query = q("job", ["job.count"])] = QUERIES;
		const input = { model: deriveModel, query, principal, now: NOW, calendar };
		await expect(runQuery(input, session(db))).rejects.toMatchObject({ code: "TENANT_MISSING" });
		const custom = customReader(memorySource(DERIVE_ROWS), context);
		await expect(readQuery(input, custom)).rejects.toMatchObject({ code: "TENANT_MISSING" });
		expect(() => evaluate({ ...input, data: DERIVE_ROWS })).toThrow(/tenant key "org"/u);
	});
});
