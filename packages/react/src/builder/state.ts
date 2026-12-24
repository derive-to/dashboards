import type {
	DateRange,
	DimensionCut,
	EntryId,
	Grain,
	Op,
	Primitive,
	StoredFilter,
	StoredQuery,
} from "@derive-to/dashboards-core";
import { formulaRefs, parseMemberId } from "@derive-to/dashboards-core";
import {
	type BuilderState,
	cleared,
	DEFAULT_RANGE,
	defaultTime,
	fitWhole,
	freshId,
	lastPart,
	ownFigures,
	refersTo,
	setKind,
	startQuery,
	withQuery,
} from "./base";
import { type Display, isTypedFigure, setOption, toggleEntry } from "./display";
import {
	addCondition,
	type GroupMode,
	narrowed,
	removeNode,
	replaceCondition,
	setMode,
	treeOf,
} from "./filter-tree";
import { needOf } from "./kind-needs";
import { fieldIn, type Meta } from "./labels";
import { grainKept } from "./ranges";

/** The builder's changes to measures, groups, time and filters. Calcs are in `calc.ts`. */

const GROUP_LIMIT = 10;
/** A group that splits a chart into series starts at as many as there are series colours, so none repeats. */
const SPLIT_LIMIT = 6;
const sourceOf = (member: string) => parseMemberId(member)?.source ?? member;

/**
 * What an entry is added with beyond its member: the parameters a member that takes them is
 * asked with, and a name of its own. A host that adds such an entry gives both, since the
 * member's own label says nothing of which one it is.
 */
export type EntryExtra = { params?: Params; label?: string };

/** The parameters an entry asks its member with. */
type Params = NonNullable<StoredQuery["measures"][number]["params"]>;

const extraOf = (extra: EntryExtra | undefined) => ({
	...(extra?.params === undefined ? {} : { params: extra.params }),
	...(extra?.label === undefined || extra.label === "" ? {} : { label: extra.label }),
});

/** Parameters as one text, whatever order their keys were written in. */
const askKey = (params: Params | undefined) =>
	JSON.stringify(Object.entries(params ?? {}).toSorted(([a], [b]) => a.localeCompare(b)));

/** Whether two entries read the same thing: one member, asked with the same parameters. */
const sameAsk = (a: { params?: Params }, b: EntryExtra | undefined) =>
	askKey(a.params) === askKey(b?.params);

/**
 * Adds a measure. One from another source starts a new query on that source, over the dates the
 * widget read and by the same grain: its fields and filters are the old source's, so they go,
 * but the period a person picked is no source's. One the query has already is added again, as a
 * second slice of it.
 */
export function addMeasure(
	meta: Meta,
	state: BuilderState,
	measure: string,
	extra?: EntryExtra,
): BuilderState {
	const name = sourceOf(measure);
	const current = state.query;
	if (current === undefined || current.source !== name) {
		const kept = current?.time;
		const fresh = defaultTime(meta, name, kept?.range ?? state.startRange);
		const time =
			fresh === undefined || kept?.grain === undefined ? fresh : { ...fresh, grain: kept.grain };
		return startQuery(meta, state, {
			kind: "aggregate",
			source: name,
			measures: [{ id: freshId(undefined, lastPart(measure)), measure, ...extraOf(extra) }],
			...(time === undefined ? {} : { time }),
		});
	}
	// The same measure may be added again: each takes a name and a filter of its own, so two of
	// one measure are two slices of it side by side.
	const added = { id: freshId(current, lastPart(measure)), measure, ...extraOf(extra) };
	return withQuery(meta, state, { ...current, measures: [...current.measures, added] });
}

/** Removes a measure, and every calc and ranking that read it. The last one empties the query. */
export function removeMeasure(meta: Meta, state: BuilderState, id: EntryId): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const measures = query.measures.filter((m) => m.id !== id);
	if (measures.length === 0) return cleared(meta, state);
	const calc = (query.calc ?? [])
		.filter((c) => !refersTo(c.formula, id))
		// A typed figure read beside the measure that goes is read beside the first one left; a
		// host's own calc keeps what it says (its entry gone, it reads as itself).
		.map((c) =>
			c.readsAs === id && isTypedFigure(c) ? { ...c, readsAs: measures[0]?.id ?? id } : c,
		);
	const dimensions = (query.dimensions ?? []).map(({ rankBy, ...d }) =>
		rankBy === undefined || rankBy.by === id ? d : { ...d, rankBy },
	);
	return withQuery(meta, state, { ...query, measures, dimensions, calc });
}

/**
 * Groups by a field, keeping its top values with the rest as Other. Other is on the newest
 * group, which splits the ones before it (a bar's segments); one field at most keeps it. A
 * grouped widget has a Total row.
 */
export function addGroup(
	meta: Meta,
	state: BuilderState,
	member: string,
	extra?: EntryExtra,
): BuilderState {
	const query = state.query;
	const has = (query?.dimensions ?? []).some((d) => d.member === member && sameAsk(d, extra));
	if (query === undefined || has) return state;
	const splits = (query.dimensions ?? []).length > 0 || query.time?.grain !== undefined;
	const dimension = {
		id: freshId(query, lastPart(member)),
		member,
		...extraOf(extra),
		limit: splits ? SPLIT_LIMIT : GROUP_LIMIT,
		other: true,
	};
	const before = (query.dimensions ?? []).map((d) => ({ ...d, other: false }));
	return withQuery(meta, state, withTotal(meta, { ...query, dimensions: [...before, dimension] }));
}

/** Changes a group's top N, its ranking, or whether the rest show as Other: Other moves to it. */
export function cutGroup(
	meta: Meta,
	state: BuilderState,
	id: EntryId,
	cut: DimensionCut<EntryId>,
): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const moved = cut.other === true;
	const dimensions = (query.dimensions ?? []).map((d) => {
		if (d.id === id) return { ...d, ...cut };
		return moved ? { ...d, other: false } : d;
	});
	return withQuery(meta, state, { ...query, dimensions });
}

export function removeGroup(meta: Meta, state: BuilderState, id: EntryId): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const gone = (query.dimensions ?? []).find((d) => d.id === id);
	const dimensions = (query.dimensions ?? []).filter((d) => d.id !== id);
	const next = { ...query, dimensions };
	// A Total row comes back only where the group that goes was why there was none: a query
	// written with no Total keeps it so. One that no longer groups keeps what it had.
	const heldBack = gone !== undefined && fieldIn(meta, gone.member)?.total === false;
	const asks = query.total === true || (heldBack && query.total !== false);
	return withQuery(meta, state, asks && dimensions.length > 0 ? withTotal(meta, next) : next);
}

/**
 * A grouped query with its Total row, unless a field it groups by has none that adds up
 * (`total: false`, its own field or one a join away): a total then is not asked.
 */
function withTotal(meta: Meta, query: StoredQuery): StoredQuery {
	const { total: _was, ...rest } = query;
	const dimensions = query.dimensions ?? [];
	const adds =
		dimensions.length > 0 && dimensions.every((d) => fieldIn(meta, d.member)?.total !== false);
	return adds ? { ...rest, total: true } : rest;
}

/** Moves a group to a position: the first group is the x axis, the next one splits it. */
export function moveGroup(meta: Meta, state: BuilderState, id: EntryId, to: number): BuilderState {
	const query = state.query;
	const dims = [...(query?.dimensions ?? [])];
	const from = dims.findIndex((d) => d.id === id);
	const [moved] = from === -1 ? [] : dims.splice(from, 1);
	if (query === undefined || moved === undefined) return state;
	dims.splice(Math.max(0, Math.min(to, dims.length)), 0, moved);
	return withQuery(meta, state, { ...query, dimensions: dims });
}

type Time = NonNullable<StoredQuery["time"]>;

/** A change to the time part. A grain of "total" is one total; a compare of "none" drops it. */
export type TimeChange = {
	dimension?: string;
	grain?: Grain | "total";
	range?: DateRange;
	compare?: NonNullable<Time["compare"]> | "none";
};

const grainOf = (grain: TimeChange["grain"]) =>
	grain === undefined || grain === "total" ? {} : { grain };
const compareOf = (compare: TimeChange["compare"]) =>
	compare === undefined || compare === "none" ? {} : { compare };

function timeOf(current: Partial<Time>, change: TimeChange): Time | undefined {
	const dimension = change.dimension ?? current.dimension;
	if (dimension === undefined) return undefined;
	const range = change.range ?? current.range ?? DEFAULT_RANGE;
	// A range too long for the grain it had is drawn by one it reads well at.
	const had = current.grain;
	const kept = had === undefined || change.range === undefined ? had : grainKept(range, had);
	return {
		dimension,
		range,
		...grainOf(change.grain ?? kept),
		...compareOf(change.compare ?? current.compare),
	};
}

/** The calcs a previous value can no longer feed: with a grain, or with no comparison. */
function stale(query: StoredQuery, time: Time): NonNullable<StoredQuery["calc"]> {
	if (time.grain === undefined && time.compare !== undefined) return [];
	const calcs = query.calc ?? [];
	const out = calcs.filter((c) => formulaRefs(c.formula).some((r) => r.of === "previous"));
	const dependents = calcs.filter((c) => out.some((o) => refersTo(c.formula, o.id)));
	return [...out, ...dependents.filter((d) => !out.includes(d))];
}

/**
 * Picks the kind (`setKind`). A kind with no time axis (a scatter, parts, a funnel) picked for a
 * widget drawn over time reads its whole period at once, as a line picked for a lone value is
 * given its dates: the preview draws the kind picked, never the chart it would fall back to.
 * A line picked for a widget that compares is drawn with its period before (`drawnCompared`).
 */
export function pickKind(meta: Meta, state: BuilderState, kind: string): BuilderState {
	const from = beforeTrying(state);
	const { tried: _was, ...picked } = drawnAs(meta, from, kind);
	if (kind === from.kind) return picked;
	const { query, display } = picked;
	return { ...picked, tried: { from, query, display } };
}

/**
 * The widget the kinds are being tried on: the state before the first pick, where nothing but the
 * kind (and the words) changed since. A kind passed on the way takes nothing from the next one.
 */
function beforeTrying(state: BuilderState): BuilderState {
	const { tried, ...now } = state;
	if (tried === undefined || tried.query !== now.query || tried.display !== now.display) return now;
	const { description: _said, ...from } = tried.from;
	return {
		...from,
		title: now.titleSet ? now.title : from.title,
		titleSet: now.titleSet,
		...(now.description === undefined ? {} : { description: now.description }),
	};
}

/** The state drawn as a kind, with what that kind asks of its dates. */
function drawnAs(meta: Meta, state: BuilderState, kind: string): BuilderState {
	const next = setKind(meta, state, kind);
	if (kind === state.kind) return next;
	if (needOf(kind, next.query) === "whole") return setTime(meta, next, { grain: "total" });
	const compare = next.query?.time?.compare;
	return compare === undefined ? next : drawnCompared(meta, next, { compare });
}

/**
 * A query with its new time. A lone group that a new grain makes the chart's series, still at a
 * group's first cut, takes a split's, and a group's again once the grain is gone.
 */
function withTime(query: StoredQuery, time: Time): StoredQuery {
	const [only, ...more] = query.dimensions ?? [];
	const [was, now] = [query.time?.grain, time.grain].map((grain) =>
		grain === undefined ? GROUP_LIMIT : SPLIT_LIMIT,
	);
	return only !== undefined &&
		now !== undefined &&
		was !== now &&
		more.length === 0 &&
		only.limit === was
		? { ...query, time, dimensions: [{ ...only, limit: now }] }
		: { ...query, time };
}

/**
 * Changes the time part: its field, grain, range or comparison. A change or difference reads
 * the whole range against the previous one; a grain or a dropped comparison removes it, and
 * the state says which, so the builder can say so in one line instead of failing.
 */
export function setTime(meta: Meta, state: BuilderState, change: TimeChange): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const time = timeOf(
		query.time ?? defaultTime(meta, query.source, state.startRange) ?? {},
		change,
	);
	if (time === undefined) return state;
	const gone = stale(query, time);
	const calc = (query.calc ?? []).filter((c) => !gone.includes(c));
	const asked = { ...withTime(query, time), calc };
	const next = drawnCompared(meta, withQuery(meta, state, asked), change);
	return gone.length === 0 ? next : { ...next, removed: gone.map((c) => c.label ?? c.id) };
}

/**
 * A line compared with a period is drawn with it: picking a comparison for one line fills to its
 * period before, and dropping the comparison drops that fill. A line tile draws no period
 * before unless a fill asks for it, so a comparison picked would otherwise draw nothing.
 */
function drawnCompared(meta: Meta, state: BuilderState, change: TimeChange): BuilderState {
	if (state.kind !== "line" || change.compare === undefined || state.query === undefined)
		return state;
	const between = displayIn(state)["between"];
	const named = Array.isArray(between) ? between.length : 0;
	if (change.compare === "none")
		return named === 1 ? setDisplay(meta, state, "between", []) : state;
	const line = oneLineOverTime(state.query);
	return named > 0 || line === undefined ? state : setDisplay(meta, state, "between", [line]);
}

/** The one value of a query drawn as one line over time, by its id; none for anything else. */
function oneLineOverTime(query: StoredQuery): string | undefined {
	const [only, ...more] = query.measures;
	if (only === undefined || more.length > 0 || (query.calc ?? []).length > 0) return undefined;
	const overTime = query.time?.grain !== undefined && (query.dimensions ?? []).length === 0;
	return overTime ? only.id : undefined;
}

/**
 * Which filter a change is to: the query's own, or (with `measure`) the one a single measure
 * counts by, which narrows that measure alone.
 */
export type FilterScope = { measure?: EntryId };

/** The filter a scope names. */
export const filterIn = (query: StoredQuery, scope: FilterScope): StoredFilter | undefined =>
	scope.measure === undefined
		? query.filters
		: query.measures.find((m) => m.id === scope.measure)?.filter;

/** The query with a scope's filter replaced; none when the filter is gone. */
function withFilter(
	meta: Meta,
	state: BuilderState,
	filter: StoredFilter | undefined,
	scope: FilterScope,
): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	if (scope.measure !== undefined) {
		const measures = query.measures.map((m) => {
			if (m.id !== scope.measure) return m;
			const { filter: _old, ...without } = m;
			return filter === undefined ? without : { ...without, filter };
		});
		return withQuery(meta, state, { ...query, measures });
	}
	const { filters: _old, ...without } = query;
	return withQuery(meta, state, filter === undefined ? without : { ...without, filters: filter });
}

/** Adds a condition: at the top, to a group, or (`group: "new"`) as a new group of one. */
export function addFilter(
	meta: Meta,
	state: BuilderState,
	filter: {
		member: string;
		op: Op;
		values: readonly Primitive[];
		group?: string;
		/** The condition narrows the whole filter, whatever its parts match by (`narrowed`). */
		around?: boolean;
	} & FilterScope,
): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const { group, measure, around, ...condition } = filter;
	const scope = measure === undefined ? {} : { measure };
	const before = filterIn(query, scope);
	const after =
		around === true ? narrowed(before, condition) : addCondition(before, condition, group);
	return withFilter(meta, state, after, scope);
}

/**
 * The condition that keeps only rows where a field has a value, when every row must pass it: a
 * top condition of a filter that matches all its parts, or its one part. One among parts that
 * match by any keeps nothing out.
 */
function hasValueOn(query: StoredQuery, member: string) {
	const tree = treeOf(filterIn(query, {}));
	const binds = tree.mode === "all" || tree.children.length === 1;
	const found = tree.children.find(
		(c) => c.kind === "condition" && c.node.member === member && c.node.op === "set",
	);
	return { id: binds && found?.kind === "condition" ? found.node.id : undefined };
}

/** Whether a field's empty values are hidden: a "has a value" on it that every row must pass. */
export function hidesEmpty(query: StoredQuery, member: string): boolean {
	return hasValueOn(query, member).id !== undefined;
}

/** Hides or shows a field's empty values: a "has a value" condition on it in the query's filter. */
export function hideEmpty(
	meta: Meta,
	state: BuilderState,
	change: { member: string; hidden: boolean },
): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const { id } = hasValueOn(query, change.member);
	if (change.hidden === (id !== undefined)) return state;
	return id === undefined
		? addFilter(meta, state, { member: change.member, op: "set", values: [], around: true })
		: removeFilter(meta, state, id);
}

/** Removes a condition, a group, or a part the builder keeps as written. */
export function removeFilter(
	meta: Meta,
	state: BuilderState,
	id: string,
	scope: FilterScope = {},
): BuilderState {
	return state.query === undefined
		? state
		: withFilter(meta, state, removeNode(filterIn(state.query, scope), id), scope);
}

/**
 * A condition's test changed where it stands (`replaceCondition`): its place among the filter's
 * parts stays, as Explore edits a pick of its sentence, and it is the person's own from then on.
 */
export function replaceFilter(
	meta: Meta,
	state: BuilderState,
	change: { id: string; member: string; op: Op; values: readonly Primitive[] } & FilterScope,
): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const { id, measure, ...condition } = change;
	const scope = measure === undefined ? {} : { measure };
	return withFilter(meta, state, replaceCondition(filterIn(query, scope), id, condition), scope);
}

/** How the top matches its parts, or (with `group`) how a group matches its conditions. */
export function setFilterMode(
	meta: Meta,
	state: BuilderState,
	change: { mode: GroupMode; group?: string } & FilterScope,
): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const scope = change.measure === undefined ? {} : { measure: change.measure };
	const next = setMode(filterIn(query, scope), change.mode, change.group);
	return withFilter(meta, state, next, scope);
}

/** The state's display, or none yet. */
const displayIn = (state: BuilderState): Display => state.display ?? {};

/**
 * Sets one of the tile's display options, or clears it with its default (false, empty text, no
 * entry): a cleared option is removed, not stored. The query is untouched, so nothing reruns.
 */
export function setDisplay(
	_meta: Meta,
	state: BuilderState,
	name: string,
	value: unknown,
): BuilderState {
	const { dropped: _last, ...rest } = state;
	// A figure typed for this option goes when the option names something else.
	return ownFigures(state.display, { ...rest, display: setOption(displayIn(state), name, value) });
}

/** Ticks or unticks one entry of an option that names several (a table's bars, a list's subtitle). */
export function toggleDisplay(
	_meta: Meta,
	state: BuilderState,
	change: { name: string; entry: EntryId; on: boolean },
): BuilderState {
	const { dropped: _last, ...rest } = state;
	// A table's small charts are of the buckets beside its whole: ticking the first asks for the
	// whole, and unticking the last drops it.
	return fitWhole({ ...rest, display: toggleEntry(displayIn(state), state.query, change) });
}
