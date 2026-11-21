import * as fc from "fast-check";
import type { BoundFilter, LockEntry, WireQuery } from "../src/index";

/**
 * Queries on the Derive fixture's child sources, which reach their tenant and policy through
 * a parent (`via`): measures with a filter of their own (a `where`, and a line's filter), a
 * distinct count, a member read through the join to a parent that a where can hide, and a lock
 * on the parent that guards each fact row.
 */
const CHILDREN = {
	version: { measures: ["count", "artifacts"], own: "source", values: ["web", "mcp"] },
	comment: { measures: ["count", "openThreads"], own: "state", values: ["open", "resolved"] },
	view: { measures: ["count", "viewers"], own: "viewerKind", values: ["user", "anon"] },
} as const;

type Child = keyof typeof CHILDREN;

const leafOn = (member: string, values: readonly string[]) =>
	fc.record({
		member: fc.constant(member),
		op: fc.constantFrom("equals" as const, "notEquals" as const, "in" as const, "notSet" as const),
		values: fc.subarray([...values]),
	});

function childQuery(source: Child): fc.Arbitrary<WireQuery> {
	const spec = CHILDREN[source];
	const own = `${source}.${spec.own}`;
	const joined = [`${source}.artifact.kind`, `${source}.artifact.workspaceAccess`];
	const parentLeaf = leafOn(`${source}.artifact.kind`, ["page", "deck"]);
	return fc
		.record({
			measures: fc.subarray([...spec.measures], { minLength: 1 }),
			line: fc.option(leafOn(own, spec.values), { nil: undefined }),
			dims: fc.subarray([own, ...joined]),
			filters: fc.option(fc.oneof(leafOn(own, spec.values), parentLeaf), { nil: undefined }),
			limit: fc.option(fc.integer({ min: 1, max: 2 }), { nil: undefined }),
			other: fc.boolean(),
			total: fc.boolean(),
			grain: fc.option(fc.constantFrom("day" as const, "week" as const), { nil: undefined }),
			compare: fc.boolean(),
			whole: fc.boolean(),
		})
		.map(
			(r): WireQuery => ({
				kind: "aggregate",
				source,
				measures: r.measures.map((m, i) => ({
					id: `m${i + 1}` as const,
					measure: `${source}.${m}`,
					...(i === 0 && r.line !== undefined ? { filter: r.line } : {}),
				})),
				dimensions: r.dims.map((member, i) => ({ id: `d${i + 1}` as const, member })),
				...(r.filters === undefined ? {} : { filters: r.filters }),
				...(r.limit === undefined ? {} : { limit: r.limit, other: r.other }),
				total: r.total,
				time: {
					dimension: `${source}.createdAt`,
					...(r.grain === undefined ? {} : { grain: r.grain }),
					range: { from: "2026-11-01T00:00:00Z", to: "2026-11-04T00:00:00Z" },
					...(r.compare ? { compare: "previous_period" as const } : {}),
					...(r.whole && r.grain !== undefined ? { whole: true as const } : {}),
				},
			}),
		);
}

export const viaQuery: fc.Arbitrary<WireQuery> = fc.oneof(
	childQuery("version"),
	childQuery("comment"),
	childQuery("view"),
);

/** No lock, or one on the parent artifact, which guards each child row through its join. */
export const viaLocks = fc.constantFrom<readonly LockEntry<BoundFilter>[]>(
	[],
	[{ on: "artifact", filter: { member: "artifact.kind", op: "equals", values: ["page"] } }],
);
