import type { Primitive } from "../types/primitives";
import { aliasPart } from "./alias";
import type { Cuts } from "./drill/types";
import type { WireFilter } from "./filter";
import { withoutGrain } from "./fold";
import { formulaRefs } from "./formulas";
import type { Cell, WireQuery } from "./types";

/**
 * A dimension's own limit, as queries every engine already answers. Its values are ranked
 * alone, over the whole range, by its own ranking (`rankQuery`); the query then runs with
 * a filter keeping those values (`keptQuery`); and with `other`, the values left out run as
 * one more query without that dimension (`segmentOtherQuery`). So a cut is exact for every
 * measure, distinct counts and percentiles included, and needs nothing new from an engine.
 */

type Dimension = NonNullable<WireQuery["dimensions"]>[number];

/**
 * Each limited dimension's values in rank order, by its index: one more than its limit when
 * more exist, so a query can tell that the limit left something out.
 */
export type Kept = ReadonlyMap<number, readonly Cell[]>;

/** The values a dimension keeps: its ranked values up to its limit. */
function keptOf(query: WireQuery, index: number, ranked: readonly Cell[]): readonly Cell[] {
	const limit = query.dimensions?.[index]?.limit;
	return limit === undefined ? ranked : ranked.slice(0, limit);
}

/** What each limited dimension kept, as a drill's Other reads it: the values, cut to the limit. */
export const segmentCuts = (query: WireQuery, kept: Kept): Cuts => ({
	segments: [...kept].map(([i, ranked]) => [i, keptOf(query, i, ranked)] as const),
});

/** Whether any dimension has a limit of its own. */
export const hasSegments = (query: WireQuery): boolean =>
	(query.dimensions ?? []).some((d) => d.limit !== undefined);

/** The indexes of the dimensions with a limit of their own. */
export const limitedDimensions = (query: WireQuery): number[] =>
	(query.dimensions ?? []).flatMap((d, i) => (d.limit === undefined ? [] : [i]));

const plain = ({ id, member, params }: Dimension) =>
	params === undefined ? { id, member } : { id, member, params };

/**
 * The range a ranking reads: no grain, and no comparison unless a formula reads the earlier
 * period (`previous`), which a ranking by it needs and which needs the comparison.
 */
function rankTime(query: WireQuery): WireQuery["time"] {
	const time = withoutGrain(query).time;
	if (time === undefined) return undefined;
	const { compare, ...rest } = time;
	const previous = (query.calc ?? []).some((c) =>
		formulaRefs(c.formula).some((r) => r.of === "previous"),
	);
	return previous && compare !== undefined ? { ...rest, compare } : rest;
}

/**
 * The query that ranks one dimension's values alone, over the whole range, by its `rankBy`:
 * by default the first measure descending. Ties go by the value, as in every ranking.
 */
export function rankQuery(query: WireQuery, index: number): WireQuery {
	const dimension = query.dimensions?.[index];
	if (dimension === undefined) throw new RangeError(`There is no dimension ${index}.`);
	const time = rankTime(query);
	return {
		kind: query.kind,
		source: query.source,
		measures: query.measures,
		dimensions: [plain({ ...dimension, id: "d1" })],
		...(time === undefined ? {} : { time }),
		...(query.filters === undefined ? {} : { filters: query.filters }),
		...(query.calc === undefined ? {} : { calc: query.calc }),
		order: [dimension.rankBy ?? { by: "m1", dir: "desc" }],
		// One more than kept, so the answer says whether the limit left a value out.
		limit: (dimension.limit ?? 0) + 1,
		...(query.params === undefined ? {} : { params: query.params }),
	};
}

/**
 * The query without its dimensions' cuts: the rows its totals and `total` refs read, so a
 * dimension's limit never changes a total or a share, as the query's own limit does not.
 */
export const uncutQuery = (query: WireQuery): WireQuery => keptQuery(query, new Map());

/** Rows whose value of `member` is one of `values`, null included when it is one. */
function keptFilter(member: string, values: readonly Cell[]): WireFilter {
	const present = values.filter(
		(v): v is Exclude<Primitive, null> => v !== null && typeof v !== "object",
	);
	const leaves: WireFilter[] = [{ member, op: "in", values: present, broad: true }];
	if (values.includes(null)) leaves.push({ member, op: "notSet", values: [] });
	return { any: leaves };
}

function withFilters(query: WireQuery, extra: readonly WireFilter[]): WireFilter | undefined {
	const all = [...(query.filters === undefined ? [] : [query.filters]), ...extra];
	return all.length === 0 ? undefined : { all };
}

function keptFilters(query: WireQuery, kept: Kept, except?: number): WireFilter[] {
	const dims = query.dimensions ?? [];
	return [...kept].flatMap(([i, ranked]) => {
		const member = dims[i]?.member;
		if (member === undefined || i === except) return [];
		return [keptFilter(member, keptOf(query, i, ranked))];
	});
}

/** The query itself, its limited dimensions filtered to the values they keep. */
export function keptQuery(query: WireQuery, kept: Kept): WireQuery {
	const filters = withFilters(query, keptFilters(query, kept));
	return {
		...query,
		dimensions: (query.dimensions ?? []).map((d) => plain(d)),
		...(filters === undefined ? {} : { filters }),
	};
}

/**
 * With a dimension's `other`: the rows of every value it left out, grouped by the other
 * dimensions, which keep their own cuts. The query's own limit, Other and totals are not
 * repeated here. Undefined when no dimension keeps Other, or its limit left nothing out.
 */
export function segmentOtherQuery(query: WireQuery, kept: Kept): WireQuery | undefined {
	const dims = query.dimensions ?? [];
	const index = dims.findIndex((d) => d.other === true);
	const dimension = dims[index];
	const ranked = kept.get(index) ?? [];
	if (dimension === undefined || ranked.length <= (dimension.limit ?? Infinity)) return undefined;
	const left = keptFilter(dimension.member, keptOf(query, index, ranked));
	const filters = withFilters(query, [...keptFilters(query, kept, index), { not: left }]);
	const { limit: _l, other: _o, total: _t, dimensions: _dims, order, ...rest } = query;
	const ordered = (order ?? []).filter((e) => e.by !== dimension.id);
	const remaining = dims
		.filter((_d, i) => i !== index)
		.map((d, i) => ({ ...plain(d), id: `d${i + 1}` as const }));
	return {
		...rest,
		...(remaining.length === 0 ? {} : { dimensions: remaining }),
		...(filters === undefined ? {} : { filters }),
		...(ordered.length === 0 ? {} : { order: renumber(ordered, index) }),
	};
}

/**
 * The rows `keptQuery` and `segmentOtherQuery` both read, as one query: the query with every
 * cut but the one that keeps Other (`rows`), and that dimension's kept filter (`kept`). The
 * kept query's rows are the ones `kept` is true for; Other's, the ones it is false for.
 * Undefined when `segmentOtherQuery` is.
 */
export function segmentSplit(
	query: WireQuery,
	kept: Kept,
): { index: number; kept: WireFilter; rows: WireQuery } | undefined {
	const dims = query.dimensions ?? [];
	const index = dims.findIndex((d) => d.other === true);
	const dimension = dims[index];
	const ranked = kept.get(index) ?? [];
	if (dimension === undefined || ranked.length <= (dimension.limit ?? Infinity)) return undefined;
	const filters = withFilters(query, keptFilters(query, kept, index));
	const rows: WireQuery = {
		...query,
		dimensions: dims.map((d) => plain(d)),
		...(filters === undefined ? {} : { filters }),
	};
	return { index, kept: keptFilter(dimension.member, keptOf(query, index, ranked)), rows };
}

/** Order entries after a dimension is removed: later dimension aliases move down by one. */
function renumber(
	order: NonNullable<WireQuery["order"]>,
	removed: number,
): NonNullable<WireQuery["order"]> {
	return order.map((entry) => {
		const { kind, index } = aliasPart(entry.by);
		if (kind !== "dimension") return entry;
		return index > removed ? { ...entry, by: `d${index}` as const } : entry;
	});
}

/** The row position of the dimension that keeps Other, after the bucket; -1 when none does. */
export function foldedColumn(query: WireQuery): number {
	const index = (query.dimensions ?? []).findIndex((d) => d.other === true);
	return index < 0 ? -1 : (query.time?.grain === undefined ? 0 : 1) + index;
}

/** A segment-Other row in the query's own layout: the folded dimension's cell is null. */
function segmentOtherRow(query: WireQuery, row: readonly Cell[]): Cell[] {
	const at = foldedColumn(query);
	return [...row.slice(0, at), null, ...row.slice(at)];
}

type Rows = readonly (readonly Cell[])[];

/** Levels that may hold a segment Other: an answer's, its whole's, its comparison's. */
type Segmented = { segmentOther?: Cell[][] };

/** An answer as the segment-Other rows are placed in it: its own, its whole's, its comparison's. */
type Placing = Segmented & {
	whole?: Segmented;
	compare?: Segmented & { whole?: Segmented };
};

/** The answer to `segmentOtherQuery`, and with `time.whole` its whole and its comparison's. */
type Folded = {
	truncated?: true;
	rows: Rows;
	whole?: { rows: Rows };
	compare?: { rows: Rows; whole?: { rows: Rows } };
};

const segmentOf = (rows: Cell[][] | undefined) =>
	rows === undefined ? {} : { segmentOther: rows };

/** The answer to `segmentOtherQuery`'s whole, as an answer of its own. */
function foldedWhole(folded: Folded | undefined): Folded | undefined {
	if (folded?.whole === undefined) return undefined;
	const before = folded.compare?.whole;
	return { rows: folded.whole.rows, ...(before === undefined ? {} : { compare: before }) };
}

/**
 * The kept query's answer with Other's rows (`folded`, the answer to `segmentOtherQuery`), now
 * and in the comparison period, and with `time.whole` in each whole, in its own layout: the
 * query without its grain. A level the answer does not have gets none.
 */
export function withSegmentOthers<A extends Placing>(
	query: WireQuery,
	answer: A,
	folded: Folded | undefined,
): A {
	const rows = segmentOthers(query, folded);
	const wholes = segmentOthers(withoutGrain(query), foldedWhole(folded));
	const { whole, compare } = answer;
	const before = compare?.whole;
	return {
		...answer,
		...(folded?.truncated ? { truncated: true as const } : {}),
		...segmentOf(rows.now),
		...(whole === undefined ? {} : { whole: { ...whole, ...segmentOf(wholes.now) } }),
		...(compare === undefined
			? {}
			: {
					compare: {
						...compare,
						...segmentOf(rows.before),
						...(before === undefined ? {} : { whole: { ...before, ...segmentOf(wholes.before) } }),
					},
				}),
	};
}

/**
 * The segment-Other rows of an answer and of its comparison period, in the query's layout,
 * from the answer to `segmentOtherQuery`. Each is absent when it has no row.
 */
function segmentOthers(
	query: WireQuery,
	folded: { rows: Rows; compare?: { rows: Rows } } | undefined,
): { now?: Cell[][]; before?: Cell[][] } {
	const marked = (rows: Rows | undefined) =>
		rows === undefined || rows.length === 0
			? undefined
			: rows.map((r) => segmentOtherRow(query, r));
	const [now, before] = [marked(folded?.rows), marked(folded?.compare?.rows)];
	return { ...(now === undefined ? {} : { now }), ...(before === undefined ? {} : { before }) };
}
