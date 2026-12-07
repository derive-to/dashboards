import type { Doc, Widget } from "../document/types";
import type { ViewState } from "../document/view";
import { parseMemberId } from "../model/member";
import type { MetaResponse } from "../types/api";
import type { SourceName } from "../types/primitives";
import { canonical } from "../value/canonical";
import type { StoredLockEntry } from "./compose";
import { controlFields, pickField, rangeFor, tileOf } from "./compose-tile";
import type { StoredFilter } from "./filter";
import { isDateRange, pickProblem } from "./picks";
import type { Control, ControlId, DateRange, StoredQuery } from "./types";

/**
 * What `exploreFrom` could not carry from a dashboard to a free query, so a person is told:
 * a filter pick with no field on the tile's source, or a lock entry on another source than
 * the tile's (it reaches the tile through a join, which a query's own filter cannot say).
 * `label` is what a person knows it by: the filter's label, or the source the lock is on.
 */
export type Left =
	| { kind: "pick"; id: ControlId; label: string }
	| { kind: "lock"; id: string; on: SourceName; label: string };

/** A tile as a free query: its widget with the dashboard's filters in it, and what did not come. */
export type Explored = { widget: Widget; left: Left[] };

/**
 * Whether a tile's source reads a field: the model on the server, the viewer's meta in a client
 * (`metaReads`). It decides which of a control's fields a pick narrows a tile by (`pickField`).
 */
export type Reads = (source: SourceName, member: string) => boolean;

/** The id every carried part of a filter starts with, and the filter's own filter beside them. */
const CARRIED = "from:";
const TOP = "filters";
const OWN = "own";

/** A filter with every node's id under a prefix, so none meets an id of the tile's own filter. */
function prefixed(filter: StoredFilter, prefix: string): StoredFilter {
	const id = `${prefix}${filter.id}`;
	if ("all" in filter) return { id, all: filter.all.map((f) => prefixed(f, prefix)) };
	if ("any" in filter) return { id, any: filter.any.map((f) => prefixed(f, prefix)) };
	if ("not" in filter) return { id, not: prefixed(filter.not, prefix) };
	if ("some" in filter)
		return { id, some: { join: filter.some.join, where: prefixed(filter.some.where, prefix) } };
	if ("none" in filter)
		return { id, none: { join: filter.none.join, where: prefixed(filter.none.where, prefix) } };
	return { ...filter, id };
}

/**
 * The tile's own filter with the carried parts beside it, every row passing all of them. An own
 * filter that matches all of its parts takes them as more parts, so the builder shows each one
 * on its own line; any other is one part, beside them.
 */
function joined(own: StoredFilter | undefined, carried: readonly StoredFilter[]) {
	if (carried.length === 0) return own;
	if (own === undefined) return { id: TOP, all: carried };
	if ("all" in own) return { ...own, all: [...own.all, ...carried] };
	return { id: TOP, all: [{ ...own, id: OWN }, ...carried] };
}

type Carry = { carried: StoredFilter[]; left: Left[]; range?: DateRange | undefined };

/** A pick that carries nothing and leaves nothing: one for a control the dashboard no longer has. */
const NOTHING: Carry = { carried: [], left: [] };

/** A filter pick's part on the tile's source, or what was left where its source reads none of its fields. */
function carryPick(
	control: Extract<Control, { kind: "filter" }>,
	pick: ViewState["picks"][string],
	at: { source: SourceName; reads: Reads },
): Pick<Carry, "carried" | "left"> {
	const leftOut = {
		carried: [],
		left: [{ kind: "pick" as const, id: control.id, label: control.label }],
	};
	if (pickProblem(control, pick) !== undefined || isDateRange(pick)) return leftOut;
	const member = pickField(controlFields(control), at.source, (m) => at.reads(at.source, m));
	if (member === undefined) return leftOut;
	const id = `${CARRIED}pick:${control.id}`;
	return { carried: [{ id, member, op: pick.op, values: pick.values }], left: [] };
}

/** The viewer's picks: each filter pick on the tile's source, and the date range picked. */
function carryPicks(
	doc: Doc,
	view: Pick<ViewState, "picks">,
	at: { source: SourceName; reads: Reads },
): Carry {
	const read = Object.entries(view.picks).map(([id, pick]): Carry => {
		const control = doc.controls.find((c) => c.id === id);
		if (control?.kind !== "date_range")
			return control === undefined ? NOTHING : carryPick(control, pick, at);
		const fits = isDateRange(pick) && pickProblem(control, pick) === undefined;
		return { ...NOTHING, range: fits ? pick : undefined };
	});
	return {
		carried: read.flatMap((r) => r.carried),
		left: read.flatMap((r) => r.left),
		range: read.find((r) => r.range !== undefined)?.range,
	};
}

/** A lock entry: on the tile's own source, a part of its filter; on another, left. */
function carryLock(entry: StoredLockEntry, source: SourceName): Pick<Carry, "carried" | "left"> {
	if (entry.on === source)
		return { carried: [prefixed(entry.filter, `${CARRIED}lock:${entry.id}:`)], left: [] };
	return { carried: [], left: [{ kind: "lock", id: entry.id, on: entry.on, label: entry.on }] };
}

/**
 * A dashboard's tile as a free query that reads the same rows: the stored widget, its main
 * query's filter ANDed with the dashboard's filter for its source (`scope.bySource`), each filter
 * pick of `view` on the first of its control's fields the source reads (`pickField`, the rule
 * tiles are composed by), and each lock entry on its source; its range the one the tile reads
 * (`rangeFor`), unless it keeps its own. Every carried part's ids start with `from:`, so what
 * came from the dashboard is known by identity (`savedQuery`). `left` names what could not come.
 */
export function exploreFrom(
	doc: Doc,
	widgetId: string,
	view: Pick<ViewState, "picks">,
	reads: Reads,
): Explored {
	const { widget, stored } = tileOf(doc, widgetId, "main");
	const source = stored.source;
	const picked = carryPicks(doc, view, { source, reads });
	const scoped = doc.scope.bySource[source];
	const locks = (doc.scope.lock ?? []).map((entry) => carryLock(entry, source));
	const carried = [
		...(scoped === undefined ? [] : [prefixed(scoped, `${CARRIED}scope:`)]),
		...picked.carried,
		...locks.flatMap((l) => l.carried),
	];
	const filters = joined(stored.filters, carried);
	const range = stored.time === undefined ? undefined : rangeFor(widget, doc, picked.range);
	const query: StoredQuery = {
		...stored,
		...(filters === undefined ? {} : { filters }),
		...(stored.time === undefined || range === undefined
			? {}
			: { time: { ...stored.time, range } }),
	};
	return {
		widget: { ...widget, queries: { ...widget.queries, main: query } },
		left: [...picked.left, ...locks.flatMap((l) => l.left)],
	};
}

const sameJson = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);

/** Two filters alike but for their top node's id, which the builder writes as its own. */
function sameButTop(a: StoredFilter | undefined, b: StoredFilter | undefined) {
	if (a === undefined || b === undefined) return a === b;
	return sameJson({ ...a, id: TOP }, { ...b, id: TOP });
}

/** The filter without the parts that came from the dashboard: they are the dashboard's, not the tile's. */
function withoutCarried(filter: StoredFilter | undefined) {
	if (filter === undefined || !("all" in filter)) return filter;
	const kept = filter.all.filter((node) => !node.id.startsWith(CARRIED));
	return kept.length === 0 ? undefined : { ...filter, all: kept };
}

/**
 * The query to write back over a tile from a chart explored from it (`exploreFrom`): the parts
 * of its filter that came from the dashboard are left out, by their ids, since the tile takes
 * them from the dashboard again and would apply them twice; where what is left is the tile's own
 * filter as it came, the tile's filter is kept exactly. A part the person changed was taken out
 * and added again under a new id, so it is theirs and is written. Its range is the tile's own
 * unless the person changed it from `arrived`, the range it came with.
 */
export function savedQuery(
	explored: StoredQuery,
	stored: StoredQuery,
	arrived?: DateRange,
): StoredQuery {
	const left = withoutCarried(explored.filters);
	const kept = sameButTop(left, wrapped(stored.filters)) ? stored.filters : left;
	const { filters: _was, time, ...rest } = explored;
	const range =
		time !== undefined && stored.time !== undefined && sameJson(time.range, arrived)
			? stored.time.range
			: time?.range;
	return {
		...rest,
		...(kept === undefined ? {} : { filters: kept }),
		...(time === undefined || range === undefined ? {} : { time: { ...time, range } }),
	};
}

/** The tile's own filter as `joined` puts it beside carried parts, with them taken away again. */
function wrapped(own: StoredFilter | undefined): StoredFilter | undefined {
	if (own === undefined || "all" in own) return own;
	return { id: TOP, all: [{ ...own, id: OWN }] };
}

/**
 * Whether a source reads a field, by the viewer's meta: a field of its own it lists, or one a
 * join away that the joined source lists. What `exploreFrom` is given in a client.
 */
export function metaReads(meta: MetaResponse): Reads {
	return (source, member) => {
		const ref = parseMemberId(member);
		const own = meta.sources.find((s) => s.name === source);
		if (ref === undefined || own === undefined || ref.source !== source) return false;
		if (ref.join === undefined) return own.dimensions.some((d) => d.id === member);
		const join = own.joins.find((j) => j.name === ref.join);
		const target = meta.sources.find((s) => s.name === join?.source);
		return target?.dimensions.some((d) => d.id === `${target.name}.${ref.name}`) === true;
	};
}

/** A filter whose carried parts are its own: each id that marked one as the dashboard's, unmarked. */
function owned(filter: StoredFilter): StoredFilter {
	const id = filter.id.startsWith(CARRIED)
		? `${OWN}:${filter.id.slice(CARRIED.length)}`
		: filter.id;
	if ("all" in filter) return { id, all: filter.all.map(owned) };
	if ("any" in filter) return { id, any: filter.any.map(owned) };
	if ("not" in filter) return { id, not: owned(filter.not) };
	if ("some" in filter)
		return { id, some: { join: filter.some.join, where: owned(filter.some.where) } };
	if ("none" in filter)
		return { id, none: { join: filter.none.join, where: owned(filter.none.where) } };
	return { ...filter, id };
}

/**
 * A chart explored from a tile, made a widget of its own (added to a dashboard, not saved back
 * over the tile): the filters it carried from the dashboard are now its own, so exploring the
 * new tile later and saving it back keeps them.
 */
export function adopted(widget: Widget): Widget {
	const queries = Object.fromEntries(
		Object.entries(widget.queries).map(([name, query]) => [
			name,
			query.filters === undefined ? query : { ...query, filters: owned(query.filters) },
		]),
	);
	return { ...widget, queries };
}
