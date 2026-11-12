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
		time: fc.option(
			fc.record({
				grain: fc.constantFrom("day" as const, "week" as const, "month" as const),
				range: fc.constantFrom(
					{ from: "2026-11-01T00:00:00Z", to: "2026-11-05T00:00:00Z" },
					{ last: 2, unit: "week" as const, includeCurrent: true },
					{ last: 1, unit: "month" as const, includeCurrent: true },
				),
				compare: fc.option(fc.constantFrom("previous_period" as const, "previous_year" as const), {
					nil: undefined,
				}),
			}),
			{ nil: undefined },
		),
		calc: fc.option(fc.constantFrom("+" as const, "-" as const, "*" as const, "/" as const), {
			nil: undefined,
		}),
		fill: fc.constantFrom("zero" as const, "none" as const),
		fn: fc.option(fc.constantFrom("share" as const, "change" as const), { nil: undefined }),
		cuts: fc.array(
			fc.option(fc.record({ limit: fc.integer({ min: 1, max: 3 }), other: fc.boolean() }), {
				nil: undefined,
			}),
			{ minLength: 3, maxLength: 3 },
		),
		order: fc.option(
			fc.array(
				fc.record({
					by: fc.constantFrom("m1", "m2", "m3", "d1", "d2", "d3", "c2"),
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
			e.by.startsWith("c")
				? r.fn !== undefined
				: e.by.startsWith("m")
					? Number(e.by.slice(1)) <= r.measures.length
					: Number(e.by.slice(1)) <= r.dims.length,
		);
		// A change needs a comparison and no grain; without a comparison it is a share.
		const fn = r.fn === "change" && r.time?.compare === undefined ? "share" : r.fn;
		const time = r.time === undefined || fn !== "change" ? r.time : { ...r.time, grain: undefined };
		// One dimension at most keeps Other.
		const firstOther = r.cuts.findIndex((c) => c?.other === true);
		const cuts = r.cuts.map((c, i) =>
			c === undefined ? undefined : { limit: c.limit, other: c.other && i === firstOther },
		);
		return {
			...r,
			fn,
			time,
			cuts,
			order: order === undefined || order.length === 0 ? undefined : order,
		};
	})
	.map((r) => ({
		kind: "aggregate" as const,
		source: "job",
		measures: r.measures.map((measure, i) => ({ as: `m${i + 1}` as const, measure })),
		dimensions: r.dims.map((member, i) => {
			const cut = r.cuts[i];
			return {
				as: `d${i + 1}` as const,
				member,
				...(cut === undefined ? {} : { limit: cut.limit, ...(cut.other ? { other: true } : {}) }),
			};
		}),
		...(r.filters === undefined ? {} : { filters: r.filters }),
		...(r.limit === undefined ? {} : { limit: r.limit, other: r.other }),
		...(r.order === undefined
			? {}
			: {
					order: r.order.map((e) => ({
						by: e.by as `m${number}` | `d${number}` | `c${number}`,
						dir: e.dir,
					})),
				}),
		total: r.total,
		fill: r.fill,
		...(r.time === undefined
			? {}
			: {
					time: {
						dimension: "job.createdAt",
						...(r.time.grain === undefined ? {} : { grain: r.time.grain }),
						range: r.time.range,
						...(r.time.compare === undefined ? {} : { compare: r.time.compare }),
					},
				}),
		// c1: a calc over the first two measures, exact unless one of them is a float.
		// c2: the first measure (or c1) with a function.
		...calcsOf(r.calc, r.measures.length, r.fn),
	}));

function calcsOf(
	op: "+" | "-" | "*" | "/" | undefined,
	measures: number,
	fn: "share" | "change" | undefined,
): Pick<WireQuery, "calc"> {
	const c1 =
		op === undefined || measures < 2
			? undefined
			: {
					as: "c1" as const,
					formula: { op, args: [{ ref: "m1" as const }, { ref: "m2" as const }] as const },
				};
	// c2 is always the second calc, so an order entry on "c2" names it.
	const c2 = {
		as: "c2" as const,
		formula: { ref: c1 === undefined ? ("m1" as const) : ("c1" as const) },
	};
	const filler = { as: "c1" as const, formula: { ref: "m1" as const } };
	if (fn === undefined) return c1 === undefined ? {} : { calc: [c1] };
	return { calc: [c1 ?? filler, { ...c2, fn }] };
}

/** The calendars the law runs in: UTC with Monday weeks, and New York with Sunday weeks. */
const calendar = fc.constantFrom(UTC, {
	timezone: "America/New_York",
	weekStart: 0 as const,
	fiscalYearStartMonth: 1,
});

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
	it("on generated queries, principals, locks and calendars", async () => {
		await fc.assert(
			fc.asyncProperty(query, principal, locks, calendar, async (q, p, l, c) => {
				const input = {
					model: deriveModel,
					data: DERIVE_ROWS,
					query: q,
					principal: p,
					locks: l,
					now: NOW,
					calendar: c,
				};
				expect(rounded(await engine(input))).toEqual(rounded(oracle(input)));
			}),
			{ numRuns: 300 },
		);
	}, 60_000);
});
