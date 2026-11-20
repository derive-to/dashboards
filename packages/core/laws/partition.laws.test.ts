import * as fc from "fast-check";
import { expect, it } from "vitest";
import { fixtureDatabase } from "../conformance/pglite";
import type { WireQuery } from "../src/index";
import { evaluate } from "../src/oracle/index";
import { calendar, model, NOW, principal, q, statements } from "../test/fixtures/statements";

const group = fc.constantFrom(null, "", "x", "X", "é", "Ω", "other");
const row = fc.record({
	team: group,
	status: group,
	person: fc.constantFrom(null, "a", "b", "c"),
	amount: fc.constantFrom(null, "-1.00", "0.00", "2.50"),
	score: fc.integer({ min: -2, max: 2 }),
});
const grouping = fc.constantFrom("line.status", "line.team");
const orderBy = fc.constantFrom<"m1" | "m2" | "d1">("m1", "m2", "d1");

const worlds = fc.sample(fc.array(row, { minLength: 1, maxLength: 18 }), {
	seed: 18709,
	numRuns: 22,
});
const data = {
	line: worlds.flatMap((world, n) =>
		world.map((fields, i) => ({
			...fields,
			id: `${n}-${i}`,
			org_id: String(n),
			at: i % 5 === 0 ? null : `2026-11-0${String(1 + (i % 9))}T10:00:00Z`,
		})),
	),
};
const ranges = fc.constantFrom<WireQuery["time"]>(
	undefined,
	{ dimension: "line.at", range: { from: "2026-11-05", to: "2026-11-09" } },
	{
		dimension: "line.at",
		range: { from: "2026-11-05", to: "2026-11-09" },
		compare: "previous_period",
	},
);
const teamFilter = { member: "line.team", op: "equals", values: ["x"] } as const;

/** Each generated tenant has its own population, with null keys and people shared by multiple groups. */
it("ranked groups, Other and the distinct total equal the oracle across generated populations", async () => {
	const db = await fixtureDatabase(model, data);
	try {
		await fc.assert(
			fc.asyncProperty(
				fc.record({
					tenant: fc.integer({ min: 0, max: worlds.length }),
					keys: fc.uniqueArray(grouping, { minLength: 1, maxLength: 2 }),
					limit: fc.integer({ min: 1, max: 7 }),
					by: orderBy,
					time: ranges,
					filterQuery: fc.boolean(),
					filterMeasure: fc.boolean(),
					dir: fc.constantFrom<"asc" | "desc">("asc", "desc"),
				}),
				async ({ tenant, keys, limit, by, dir, time, filterQuery, filterMeasure }) => {
					const org = String(tenant);
					const dimensions: WireQuery["dimensions"] = keys.map((member, i) => ({
						id: `d${i + 1}`,
						member,
					}));
					const query = q(["line.count", "line.people", "line.amount"], {
						dimensions,
						...(time && { time }),
						...(filterQuery && { filters: teamFilter }),
						...(filterMeasure && {
							measures: [
								{ id: "m1", measure: "line.count", filter: teamFilter },
								{ id: "m2", measure: "line.people" },
								{ id: "m3", measure: "line.amount" },
							],
						}),
						limit,
						order: [{ by, dir }],
						other: true,
						total: true,
					});
					const { answer, texts } = await statements(db, query, org);
					const { columns: _columns, ...expected } = evaluate({
						model,
						data,
						query,
						principal: { ...principal, viewer: { ...principal.viewer, tenant: { org } } },
						now: NOW,
						calendar,
					});
					expect(texts.filter((text) => text.includes("GROUPING SETS"))).toHaveLength(1);
					expect(answer).toEqual(expected);
				},
			),
			{ numRuns: 60 },
		);
	} finally {
		await db.close();
	}
});
