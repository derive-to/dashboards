import type { Doc, Widget } from "../document/types";
import type { ViewState } from "../document/view";
import { parseMemberId } from "../model/member";
import type { MetaResponse } from "../types/api";
import type { IanaZone, SourceName } from "../types/primitives";
import { canonical } from "../value/canonical";
import type { StoredLockEntry } from "./compose";
import { controlFields, pickedRange, pickField, rangeFor, tileOf } from "./compose-tile";
import type { StoredFilter, WireFilter } from "./filter";
import { isSourceFilters, isValuePick, pickProblem } from "./picks";
import type { Control, ControlId, DateRange, Picks, StoredQuery } from "./types";

/**
 * What `exploreFrom` could not carry from a dashboard to a free query, so a person is told:
 * a filter pick with no field on the tile's source, a lock entry on another source than
 * the tile's (it reaches the tile through a join, which a query's own filter cannot say), or
 * the dashboard's own time zone (a free query is read in the host's, or the viewer's own).
 * `label` is what a person knows it by: the filter's label, or the source the lock is on.
 */
export type Left =
	| { kind: "pick"; id: ControlId; label: string }
	| { kind: "lock"; id: string; on: SourceName; label: string }
	| { kind: "zone"; zone: IanaZone };

type LeftLock = Extract<Left, { kind: "lock" }>;
type LeftPick = Extract<Left, { kind: "pick" }>;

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

type Carry<L extends Left = LeftPick> = {
	carried: StoredFilter[];
	left: L[];
	range?: DateRange | undefined;
};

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
	if (pickProblem(control, pick) !== undefined || !isValuePick(pick)) return leftOut;
	const member = pickField(controlFields(control), at.source, (m) => at.reads(at.source, m));
	if (member === undefined) return leftOut;
	const id = `${CARRIED}pick:${control.id}`;
	return { carried: [{ id, member, op: pick.op, values: pick.values }], left: [] };
}

/** The picks of the document's date controls alone. */
const datesOf = (doc: Doc, picks: Picks): Picks =>
	Object.fromEntries(
		Object.entries(picks).filter(([id]) =>
			doc.controls.some((c) => c.id === id && c.kind === "date_range"),
		),
	);

/** A filter as a stored query holds it: each node given an id under `prefix`, in order. */
function withIds(filter: WireFilter, prefix: string): StoredFilter {
	let n = 0;
	const at = (f: WireFilter): StoredFilter => {
		const id = `${prefix}${String(n++)}`;
		if ("all" in f) return { id, all: f.all.map(at) };
		if ("any" in f) return { id, any: f.any.map(at) };
		if ("not" in f) return { id, not: at(f.not) };
		if ("some" in f) return { id, some: { join: f.some.join, where: at(f.some.where) } };
		if ("none" in f) return { id, none: { join: f.none.join, where: at(f.none.where) } };
		return { ...f, id };
	};
	return at(filter);
}

/** A `filters` control's pick on the tile's source: its filter for that source, carried whole. */
function carrySourcePick(id: string, pick: Picks[string], source: SourceName): Carry {
	const own = isSourceFilters(pick) ? pick.bySource[source] : undefined;
	if (own === undefined) return NOTHING;
	return { carried: [withIds(own, `${CARRIED}pick:${id}:`)], left: [] };
}

/**
 * The viewer's picks: each filter pick on the tile's source, and the date range picked, which
 * is the one a tile reads (`pickedRange`, the tiles' own rule).
 */
function carryPicks(
	doc: Doc,
	view: Pick<ViewState, "picks">,
	at: { source: SourceName; reads: Reads },
): Carry {
	const read = Object.entries(view.picks).map(([id, pick]): Carry => {
		const control = doc.controls.find((c) => c.id === id);
		if (control?.kind === "filters") return carrySourcePick(id, pick, at.source);
		return control?.kind === "filter" ? carryPick(control, pick, at) : NOTHING;
	});
	return {
		carried: read.flatMap((r) => r.carried),
		left: read.flatMap((r) => r.left),
		range: pickedRange(doc, view.picks),
	};
}

/** A lock entry: on the tile's own source, a part of its filter; on another, left. */
function carryLock(
	entry: StoredLockEntry,
	source: SourceName,
): Pick<Carry<LeftLock>, "carried" | "left"> {
	if (entry.on === source)
		return { carried: [prefixed(entry.filter, `${CARRIED}lock:${entry.id}:`)], left: [] };
	return { carried: [], left: [{ kind: "lock", id: entry.id, on: entry.on, label: entry.on }] };
}

/** One of a tile's queries as a free query, and what of the dashboard it could not take. */
type Carried = { query: StoredQuery; picks: LeftPick[]; locks: LeftLock[] };

/**
 * One query of a tile as a free query: its filter ANDed with the dashboard's filter for its
 * source, each pick its source reads and each lock entry on its source; its range the one the
 * tile reads.
 */
function carriedQuery(
	doc: Doc,
	widget: Widget,
	stored: StoredQuery,
	at: { view: Pick<ViewState, "picks">; reads: Reads },
): Carried {
	const source = stored.source;
	// A widget that keeps its own filters takes none of the viewer's filter picks: its range only.
	const view =
		widget.display?.keepFilters === true ? { picks: datesOf(doc, at.view.picks) } : at.view;
	const picked = carryPicks(doc, view, { source, reads: at.reads });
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
	return { query, picks: picked.left, locks: locks.flatMap((l) => l.left) };
}

/**
 * A dashboard's tile as a free query that reads the same rows: the stored widget, each of its
 * queries' filter ANDed with the dashboard's filter for its source (`scope.bySource`), each
 * filter pick of `view` on the first of its control's fields the source reads (`pickField`, the
 * rule tiles are composed by), and each lock entry on its source; its range the one the tile
 * reads (`rangeFor`), unless it keeps its own. Every carried part's ids start with `from:`, so
 * what came from the dashboard is known by identity (`savedQuery`), and a tile's own filter
 * uses no such id. `left` names what could not come: a pick one of its queries' sources has no
 * field for, a lock on another source than a query's, and the dashboard's own time zone.
 *
 * Known gap: the dates are chosen in the library's own order (`rangeFor`'s default). A host
 * that sets `compose.datePrecedence` composes its tiles in another, which a client is not told,
 * so there a tile and the chart explored from it can read different dates.
 */
export function exploreFrom(
	doc: Doc,
	widgetId: string,
	view: Pick<ViewState, "picks">,
	reads: Reads,
): Explored {
	const { widget } = tileOf(doc, widgetId, "main");
	const each = Object.entries(widget.queries).map(
		([name, stored]) => [name, carriedQuery(doc, widget, stored, { view, reads })] as const,
	);
	// Named once each: a pick or a lock that any one of the widget's queries could not take.
	const picks = new Map(each.flatMap(([, c]) => c.picks).map((p) => [p.id, p]));
	const locks = new Map(each.flatMap(([, c]) => c.locks).map((l) => [l.id, l]));
	const zone = doc.scope.timezone;
	return {
		widget: { ...widget, queries: Object.fromEntries(each.map(([name, c]) => [name, c.query])) },
		left: [
			...picks.values(),
			...locks.values(),
			...(zone === undefined ? [] : [{ kind: "zone" as const, zone }]),
		],
	};
}

const sameJson = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);

/** Two filters alike but for their top node's id, which the builder writes as its own. */
function sameButTop(a: StoredFilter | undefined, b: StoredFilter | undefined) {
	if (a === undefined || b === undefined) return a === b;
	return sameJson({ ...a, id: TOP }, { ...b, id: TOP });
}

/** The ids of a tile's own filter's parts, as `joined` puts them beside the carried ones. */
function ownIds(stored: StoredFilter | undefined): ReadonlySet<string> {
	return new Set(stored !== undefined && "all" in stored ? stored.all.map((node) => node.id) : []);
}

/**
 * The filter without the parts that came from the dashboard: they are the dashboard's, not the
 * tile's. A part the tile had under such an id (`own`: a host wrote it so) is the tile's, and stays.
 */
function withoutCarried(filter: StoredFilter | undefined, own: ReadonlySet<string>) {
	if (filter === undefined || !("all" in filter)) return filter;
	const kept = filter.all.filter((node) => !node.id.startsWith(CARRIED) || own.has(node.id));
	return kept.length === 0 ? undefined : { ...filter, all: kept };
}

/**
 * A filter whose top matches any of its parts, with parts carried from a dashboard among them,
 * as the dashboard composes a tile: every row passes each carried part, and any of the others.
 * A dashboard's filters narrow its tiles whatever a tile's own filter matches by, so a chart
 * explored from one keeps them so when the person matches any of the parts: it reads what the
 * tile reads once saved, and what is the dashboard's stays known from what is the tile's.
 * Any other filter is given back as it is.
 */
export function carriedApart(filter: StoredFilter): StoredFilter {
	if (!("any" in filter)) return filter;
	const carried = filter.any.filter((node) => node.id.startsWith(CARRIED));
	if (carried.length === 0) return filter;
	const own = filter.any.filter((node) => !node.id.startsWith(CARRIED));
	const [only, ...more] = own;
	// One part of the person's own matches any of itself: it stands as it is, in no group.
	const theirs = only === undefined ? [] : more.length === 0 ? [only] : [{ id: OWN, any: own }];
	return { id: TOP, all: [...theirs, ...carried] };
}

/** A top that holds only the group of the person's own parts is that group: nothing stands beside it now. */
function unwrapped(filter: StoredFilter | undefined): StoredFilter | undefined {
	if (filter === undefined || !("all" in filter) || filter.all.length !== 1) return filter;
	const [only] = filter.all;
	const group = only !== undefined && only.id === OWN && ("all" in only || "any" in only);
	return group ? { ...only, id: TOP } : filter;
}

/**
 * The query to write back over a tile from a chart explored from it (`exploreFrom`): the parts
 * of its filter that came from the dashboard are left out, by their ids, since the tile takes
 * them from the dashboard again and would apply them twice; where what is left is the tile's own
 * filter as it came, the tile's filter is kept exactly. A part the person changed was taken out
 * and added again under a new id, so it is theirs and is written. A filter that matches any of
 * its parts is first read with the carried parts apart (`carriedApart`), so none of them is
 * ever written. Its range is the tile's own unless the person changed it from `arrived`, the
 * range it came with.
 */
export function savedQuery(
	explored: StoredQuery,
	stored: StoredQuery,
	arrived?: DateRange,
): StoredQuery {
	const apart = explored.filters === undefined ? undefined : carriedApart(explored.filters);
	const left = withoutCarried(apart, ownIds(stored.filters));
	const kept = sameButTop(left, wrapped(stored.filters)) ? stored.filters : unwrapped(left);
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
