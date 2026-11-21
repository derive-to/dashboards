import * as fc from "fast-check";
import { LINK, MEMBER, OTHER_ORG, OWNER } from "../conformance/helpers";
import {
	type BoundFilter,
	changeOf,
	type FormulaNode,
	type LockEntry,
	type Principal,
	shareOf,
	type WireQuery,
} from "../src/index";

/** The queries the engine law draws: every query feature, over the Derive fixture's model. */
/** The formulas c2 reads around with; the last two read the comparison period. */
const AROUND = ["share", "bucketShare", "ratio", "change", "difference"] as const;
const PREVIOUS = new Set<string>(["change", "difference"]);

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

export const query: fc.Arbitrary<WireQuery> = fc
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
				whole: fc.boolean(),
			}),
			{ nil: undefined },
		),
		calc: fc.option(fc.constantFrom("+" as const, "-" as const, "*" as const, "/" as const), {
			nil: undefined,
		}),
		fill: fc.constantFrom("zero" as const, "none" as const),
		around: fc.option(fc.constantFrom(...AROUND), { nil: undefined }),
		chained: fc.boolean(),
		cuts: fc.array(
			fc.option(
				fc.record({
					limit: fc.integer({ min: 1, max: 3 }),
					other: fc.boolean(),
					rankBy: fc.option(
						fc.record({
							by: fc.constantFrom("m1" as const, "m2" as const, "c2" as const),
							dir: fc.constantFrom("asc" as const, "desc" as const),
						}),
						{ nil: undefined },
					),
				}),
				{ nil: undefined },
			),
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
		const has = (by: string) => hasEntry(r, by);
		const order = r.order?.filter((e) => has(e.by));
		const { around, time } = aroundAndTime(r);
		// One dimension at most keeps Other; a ranking names an entry the query has.
		const firstOther = r.cuts.findIndex((c) => c?.other === true);
		const cuts = r.cuts.map((c, i) =>
			c === undefined
				? undefined
				: {
						limit: c.limit,
						other: c.other && i === firstOther,
						rankBy: c.rankBy !== undefined && has(c.rankBy.by) ? c.rankBy : undefined,
					},
		);
		return {
			...r,
			around,
			time,
			cuts,
			order: order === undefined || order.length === 0 ? undefined : order,
		};
	})
	.map((r) => ({
		kind: "aggregate" as const,
		source: "job",
		measures: r.measures.map((measure, i) => ({ id: `m${i + 1}` as const, measure })),
		dimensions: r.dims.map((member, i) => {
			const cut = r.cuts[i];
			return {
				id: `d${i + 1}` as const,
				member,
				...(cut === undefined
					? {}
					: {
							limit: cut.limit,
							...(cut.other ? { other: true } : {}),
							...(cut.rankBy === undefined ? {} : { rankBy: cut.rankBy }),
						}),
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
						// The whole needs a grain, which a previous value takes away.
						...(r.time.whole && r.time.grain !== undefined ? { whole: true as const } : {}),
					},
				}),
		// c1: a calc over the first two measures, exact unless one of them is a float.
		// c2: a formula over the first measure (or c1) that reads the total or the previous row;
		// c3, when chained, a calc of c2's own row.
		...calcsOf(r.calc, r.measures.length, r.around, r.chained),
	}));

function aroundOf(kind: (typeof AROUND)[number], ref: "m1" | "c1"): FormulaNode {
	if (kind === "share") return shareOf(ref);
	if (kind === "bucketShare") return shareOf(ref, "bucket");
	if (kind === "change") return changeOf(ref);
	if (kind === "ratio") return { op: "/", args: [{ ref }, { ref, of: "total" }] };
	return { op: "-", args: [{ ref }, { ref, of: "previous" }] };
}

function calcsOf(
	op: "+" | "-" | "*" | "/" | undefined,
	measures: number,
	around: (typeof AROUND)[number] | undefined,
	chained: boolean,
): Pick<WireQuery, "calc"> {
	const c1 =
		op === undefined || measures < 2
			? undefined
			: {
					id: "c1" as const,
					formula: { op, args: [{ ref: "m1" as const }, { ref: "m2" as const }] as const },
				};
	// c2 is always the second calc, so an order entry on "c2" names it.
	const filler = { id: "c1" as const, formula: { ref: "m1" as const } };
	if (around === undefined) return c1 === undefined ? {} : { calc: [c1] };
	const c2 = { id: "c2" as const, formula: aroundOf(around, c1 === undefined ? "m1" : "c1") };
	const c3 = {
		id: "c3" as const,
		formula: { op: "*" as const, args: [{ ref: "c2" as const }, { lit: 2 }] as const },
	};
	return { calc: [c1 ?? filler, c2, ...(chained ? [c3] : [])] };
}

type Drawn = {
	measures: readonly string[];
	dims: readonly string[];
	around: (typeof AROUND)[number] | undefined;
	time:
		| { grain?: "day" | "week" | "month" | undefined; compare?: unknown; whole?: boolean }
		| undefined;
};

/** Whether an order or ranking entry names a measure, dimension or calc the query has. */
function hasEntry(r: Drawn, by: string): boolean {
	if (by.startsWith("c")) return r.around !== undefined;
	const n = Number(by.slice(1));
	return by.startsWith("m") ? n <= r.measures.length : n <= r.dims.length;
}

/** A previous value needs a comparison and no grain; without a comparison, c2 is a share. */
function aroundAndTime<R extends Drawn>(r: R): { around: R["around"]; time: R["time"] } {
	const previous = r.around !== undefined && PREVIOUS.has(r.around);
	if (!previous) return { around: r.around, time: r.time };
	if (r.time?.compare === undefined) return { around: "share", time: r.time };
	return { around: r.around, time: { ...r.time, grain: undefined } };
}

const UTC = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;

/** The calendars the law runs in: UTC with Monday weeks, and New York with Sunday weeks. */
export const calendar = fc.constantFrom(UTC, {
	timezone: "America/New_York",
	weekStart: 0 as const,
	fiscalYearStartMonth: 1,
});

export const principal = fc.constantFrom<Principal>(OWNER, MEMBER, LINK, OTHER_ORG);
export const locks = fc.constantFrom<readonly LockEntry<BoundFilter>[]>(
	[],
	[{ on: "agent", filter: { member: "agent.name", op: "equals", values: ["writer"] } }],
	[{ on: "job", filter: { member: "job.status", op: "notEquals", values: ["failed"] } }],
);
