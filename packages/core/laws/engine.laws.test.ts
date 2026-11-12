import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { LINK, MEMBER, OTHER_ORG, OWNER } from "../conformance/helpers";
import { fixtureDatabase, session } from "../conformance/pglite";
import { EngineError, runQuery } from "../src/engine/index";
import type { BoundFilter, LockEntry, Principal, WireQuery } from "../src/index";
import { evaluate, OracleError } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";

const NOW = new Date(Date.UTC(2026, 10, 11));
const UTC = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(deriveModel, DERIVE_ROWS);
});
afterAll(() => db.close());

const leaf = fc.oneof(
	fc.record({
		member: fc.constantFrom("job.status", "job.kind", "job.agent.name"),
		op: fc.constantFrom(
			"equals",
			"notEquals",
			"in",
			"notIn",
			"contains",
			"startsWith",
			"gt",
			"set",
			"notSet",
		),
		values: fc.array(
			fc.constantFrom("done", "failed", "run", "chat", "writer", "Writer", "w", "zz"),
			{
				maxLength: 2,
			},
		),
	}),
);
const filter: fc.Arbitrary<BoundFilter> = fc.oneof(
	leaf,
	fc.record({ all: fc.array(leaf, { maxLength: 2 }) }),
	fc.record({ any: fc.array(leaf, { maxLength: 2 }) }),
	fc.record({ not: leaf }),
);

const query: fc.Arbitrary<WireQuery> = fc
	.record({
		measures: fc.subarray(["job.count", "job.spend", "job.durationP50"], { minLength: 1 }),
		dims: fc.subarray(["job.status", "job.kind", "job.agent.name"]),
		filters: fc.option(filter, { nil: undefined }),
		limit: fc.option(fc.integer({ min: 1, max: 3 }), { nil: undefined }),
		other: fc.boolean(),
		total: fc.boolean(),
		byDay: fc.boolean(),
		fill: fc.constantFrom("zero" as const, "none" as const),
		order: fc.option(
			fc.array(
				fc.record({
					by: fc.constantFrom("m1", "m2", "m3", "d1", "d2", "d3"),
					dir: fc.constantFrom("asc" as const, "desc" as const),
				}),
				{ minLength: 1, maxLength: 2 },
			),
			{ nil: undefined },
		),
	})
	.map((r) => {
		// Only entries that name a measure or dimension the query has.
		const order = r.order?.filter((e) =>
			e.by.startsWith("m")
				? Number(e.by.slice(1)) <= r.measures.length
				: Number(e.by.slice(1)) <= r.dims.length,
		);
		return { ...r, order: order === undefined || order.length === 0 ? undefined : order };
	})
	.map((r) => ({
		kind: "aggregate" as const,
		source: "job",
		measures: r.measures.map((measure, i) => ({ as: `m${i + 1}` as const, measure })),
		dimensions: r.dims.map((member, i) => ({ as: `d${i + 1}` as const, member })),
		...(r.filters === undefined ? {} : { filters: r.filters }),
		...(r.limit === undefined ? {} : { limit: r.limit, other: r.other }),
		...(r.order === undefined
			? {}
			: { order: r.order.map((e) => ({ by: e.by as `m${number}` | `d${number}`, dir: e.dir })) }),
		total: r.total,
		fill: r.fill,
		...(r.byDay
			? {
					time: {
						dimension: "job.createdAt",
						grain: "day" as const,
						range: { from: "2026-11-01T00:00:00Z", to: "2026-11-05T00:00:00Z" },
					},
				}
			: {}),
	}));

const principal = fc.constantFrom<Principal>(OWNER, MEMBER, LINK, OTHER_ORG);
const locks = fc.constantFrom<readonly LockEntry<BoundFilter>[]>(
	[],
	[{ on: "agent", filter: { member: "agent.name", op: "equals", values: ["writer"] } }],
	[{ on: "job", filter: { member: "job.status", op: "notEquals", values: ["failed"] } }],
);

function rounded(value: unknown): unknown {
	if (typeof value === "number" && !Number.isInteger(value)) return Number(value.toPrecision(9));
	if (Array.isArray(value)) return value.map((v) => rounded(v));
	if (value !== null && typeof value === "object") {
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)]));
	}
	return value;
}

function oracle(input: Parameters<typeof evaluate>[0]) {
	try {
		const { columns: _columns, ...answer } = evaluate(input);
		return answer;
	} catch (error) {
		if (error instanceof OracleError) return { error: error.code };
		throw error;
	}
}

async function engine(input: Parameters<typeof evaluate>[0]) {
	try {
		return (await runQuery(input, session(db))).answer;
	} catch (error) {
		if (error instanceof EngineError) return { error: error.code };
		throw error;
	}
}

describe("Postgres equals the oracle", () => {
	it("on generated queries, principals and locks", async () => {
		await fc.assert(
			fc.asyncProperty(query, principal, locks, async (q, p, l) => {
				const input = {
					model: deriveModel,
					data: DERIVE_ROWS,
					query: q,
					principal: p,
					locks: l,
					now: NOW,
					calendar: UTC,
				};
				expect(rounded(await engine(input))).toEqual(rounded(oracle(input)));
			}),
			{ numRuns: 300 },
		);
	}, 60_000);
});
