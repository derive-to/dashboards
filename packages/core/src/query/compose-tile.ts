import type { Doc, Widget } from "../document/types";
import { EngineError } from "../error/refusal";
import { isOnSource, resolveDimension } from "../model/member";
import type { Model } from "../model/types";
import {
	type CompositionPolicy,
	DEFAULT_COMPOSITION_POLICY,
	type LockEntry,
	type StoredLockEntry,
} from "./compose";
import { andOf, stripIds, type WireFilter } from "./filter";
import { isDateRange, isSourceFilters, pickProblem } from "./picks";
import { toWire } from "./to-wire";
import type {
	Control,
	DateRange,
	EntryId,
	Picks,
	ScopeCoverage,
	SourceFilters,
	StoredQuery,
	WireQuery,
} from "./types";

export type TileInput = {
	model: Model;
	doc: Doc;
	widgetId: string;
	/** Defaults to "main". */
	queryName?: string;
	picks?: Picks;
	policy?: CompositionPolicy;
};

/** A stored query with the dashboard's scope, the viewer's picks and the lock applied. */
export type ComposedTile = {
	widget: Widget;
	query: WireQuery;
	/** The query without the viewer's filter picks: its own and the dashboard's filters, the range picked. */
	unpicked: WireQuery;
	/** The filters the viewer's picks add, which `query` ANDs in after `unpicked`'s. */
	picked: readonly WireFilter[];
	/**
	 * Of `picked`, the filters a viewer wrote (a `filters` pick) rather than chose from the
	 * dashboard's controls: what they read is asked about as a free question asks.
	 */
	written: readonly WireFilter[];
	/** The dashboard's lock entries; they travel apart from the query. */
	lock: readonly LockEntry[];
	aliasToId: Record<string, EntryId>;
	coverage: ScopeCoverage;
};

const refuse = (code: "TILE_UNKNOWN" | "PICK_INVALID" | "SCOPE_UNFIT", message: string): never => {
	throw new EngineError(code, message);
};

/**
 * A filter control's pick as read: what it asks (`op`, `values`), and the fields it may narrow,
 * the control's own (`member`) first, then the same field on other sources (`also`). A tile
 * takes the first its source can read. A pick that does not fit the control is refused.
 */
type FilterPick =
	| (Extract<Picks[string], { op: unknown }> & { id: string; fields: readonly string[] })
	/** A `filters` control's pick: a filter for each source. */
	| (SourceFilters & { id: string });

function filterPick(
	control: Extract<Control, { kind: "filter" }>,
	pick: Picks[string],
): FilterPick {
	const problem = pickProblem(control, pick);
	if (problem !== undefined || typeof pick !== "object" || pick === null || !("op" in pick))
		return refuse("PICK_INVALID", problem ?? `The pick for "${control.id}" is not a filter.`);
	const { op, values } = pick;
	return { id: control.id, op, values, fields: controlFields(control) };
}

/** The fields a filter control may narrow: its own (`member`) first, then the same field on other sources (`also`). */
export function controlFields(control: Extract<Control, { kind: "filter" }>): readonly string[] {
	return [control.member, ...(control.also ?? [])];
}

/**
 * The field a filter pick narrows a tile on `source` by: the first of the control's fields that
 * is on that source and that the source reads (`reads`: through the model on the server, the
 * viewer's meta in a client). None when the source reads none of them, and the pick is dropped
 * there. A field of another source is passed over by its name alone, so a control over many
 * sources costs a tile one lookup, not one for each.
 */
export function pickField(
	fields: readonly string[],
	source: string,
	reads: (member: string) => boolean,
): string | undefined {
	return fields.find((id) => isOnSource(id, source) && reads(id));
}

/** The viewer's picks as read: a date range, and each filter pick (a field's, or one for each source). */
type Picked = { range?: DateRange; filters: FilterPick[] };

/**
 * The date range the viewer picked: a pick for a date control of the document that is a range
 * the control takes. Where a dashboard has more than one date control and more than one is
 * picked, the last pick's, in the order the picks are written. A pick that fits no control is
 * passed over here: whether it is refused is the caller's (a tile refuses it; Explore, which
 * opens what it can of a view, does not).
 */
export function pickedRange(doc: Doc, picks: Picks): DateRange | undefined {
	const ranges = Object.entries(picks).flatMap(([id, pick]) => {
		const control = doc.controls.find((c) => c.id === id);
		const fits =
			control?.kind === "date_range" &&
			isDateRange(pick) &&
			pickProblem(control, pick) === undefined;
		return fits ? [pick] : [];
	});
	return ranges.at(-1);
}

/** Every pick checked against the document's controls; an unknown control is refused. */
function readPicks(doc: Doc, picks: Picks): Picked {
	const filters = Object.entries(picks).flatMap(([id, pick]) => {
		const control =
			doc.controls.find((c) => c.id === id) ??
			refuse("PICK_INVALID", `There is no control "${id}".`);
		const problem = pickProblem(control, pick);
		if (problem !== undefined) refuse("PICK_INVALID", problem);
		if (control.kind === "filters" && isSourceFilters(pick))
			return [{ id, bySource: pick.bySource }];
		return control.kind === "filter" ? [filterPick(control, pick)] : [];
	});
	const range = pickedRange(doc, picks);
	return { filters, ...(range === undefined ? {} : { range }) };
}

/**
 * The filter a pick adds to a tile on `source`, or none where it is dropped: a field's pick on
 * the first of its fields the source reads (`pickField`); a filter for each source, the
 * source's own, refused (PICK_INVALID) where it names a member the source cannot read.
 */
function pickFilter(model: Model, source: string, pick: FilterPick): WireFilter | undefined {
	if ("bySource" in pick) {
		const own = pick.bySource[source];
		if (own === undefined || filterFits(model, source, own)) return own;
		return refuse(
			"PICK_INVALID",
			`The pick for "${pick.id}" names a member "${source}" cannot read.`,
		);
	}
	const member = pickField(
		pick.fields,
		source,
		(id) => resolveDimension(model, source, id) !== undefined,
	);
	return member === undefined ? undefined : { member, op: pick.op, values: pick.values };
}

/** The filters the picks add to a tile on `source`, each with its control's id (`pickFilter`). */
function pickedFilters(
	model: Model,
	source: string,
	picked: Picked,
): { id: string; filter: WireFilter }[] {
	return picked.filters.flatMap((p) => {
		const filter = pickFilter(model, source, p);
		return filter === undefined ? [] : [{ id: p.id, filter }];
	});
}

/**
 * The range a tile reads: the first present of the widget keeping its own (its query's), the
 * viewer's pick (`picked`), the dashboard's, the query's; in the order the policy gives.
 */
export function rangeFor(
	widget: Widget,
	doc: Doc,
	picked: DateRange | undefined,
	policy: CompositionPolicy = {},
): DateRange | undefined {
	const order = policy.datePrecedence ?? DEFAULT_COMPOSITION_POLICY.datePrecedence;
	const candidates = {
		widget_keep: widget.display?.keepDateRange === true ? null : undefined,
		viewer: picked,
		scope: doc.scope.dateRange,
		query: null,
	};
	const winner = order.map((source) => candidates[source]).find((range) => range !== undefined);
	return winner ?? undefined;
}

function filterFits(model: Model, source: string, filter: WireFilter): boolean {
	if ("all" in filter) return filter.all.every((f) => filterFits(model, source, f));
	if ("any" in filter) return filter.any.every((f) => filterFits(model, source, f));
	if ("not" in filter) return filterFits(model, source, filter.not);
	if ("some" in filter || "none" in filter) return true;
	return resolveDimension(model, source, filter.member) !== undefined;
}

/** The dashboard's filter for a source, refused when it names a member the source cannot read. */
function scopeFilters(model: Model, doc: Doc, source: string): WireFilter[] {
	const scoped = doc.scope.bySource[source];
	if (scoped === undefined) return [];
	const filter = stripIds(scoped);
	if (!filterFits(model, source, filter)) {
		refuse("SCOPE_UNFIT", `The dashboard's filter for "${source}" names a member it cannot read.`);
	}
	return [filter];
}

function withParts(
	wire: WireQuery,
	parts: readonly WireFilter[],
	range: DateRange | undefined,
): WireQuery {
	const and = andOf(parts);
	const filters = and === undefined ? {} : { filters: and };
	const time =
		wire.time === undefined || range === undefined ? {} : { time: { ...wire.time, range } };
	return { ...wire, ...filters, ...time };
}

/** A dashboard's widget and its stored query by name, refused (TILE_UNKNOWN) when it has neither. */
export function tileOf(
	doc: Doc,
	widgetId: string,
	queryName: string,
): { widget: Widget; stored: StoredQuery } {
	const widget =
		(Object.hasOwn(doc.widgets, widgetId) ? doc.widgets[widgetId] : undefined) ??
		refuse("TILE_UNKNOWN", `There is no widget "${widgetId}".`);
	const stored =
		(Object.hasOwn(widget.queries, queryName) ? widget.queries[queryName] : undefined) ??
		refuse("TILE_UNKNOWN", `The widget has no query "${queryName}".`);
	return { widget, stored };
}

/** The frame's options that change what a tile asks for, not only how it looks. */
export const ASKING_OPTIONS = [
	"keepDateRange",
	"keepFilters",
	"calendarTimezone",
	"compareQueries",
] as const;

/**
 * What a tile and its drill read from the document: the widget kind, its queries, its options that
 * change what it asks for, and the dashboard's scope (its filters, range and lock) and controls.
 * Two documents that agree here compose the same tiles for the same picks, so a client can key
 * a tile's answer by this and skip asking again when only a title, a place or another widget
 * changed.
 */
export function tileInputs(doc: Doc, widgetId: string) {
	const widget = doc.widgets[widgetId];
	return {
		kind: widget?.kind ?? null,
		queries: widget?.queries ?? null,
		options: ASKING_OPTIONS.map((option) => widget?.display?.[option] ?? false),
		scope: doc.scope,
		controls: doc.controls,
	};
}

/** A stored lock entry as it runs: its filter's editing ids removed. */
export function runningLock({ id: _id, filter, ...entry }: StoredLockEntry): LockEntry {
	return { ...entry, filter: stripIds(filter) };
}

/** A dashboard's lock as it runs: each entry with its filter's editing ids removed. */
export function documentLock(doc: Doc): LockEntry[] {
	return (doc.scope.lock ?? []).map((entry) => runningLock(entry));
}

/**
 * Composes one tile, by the written rules:
 *
 * - The dashboard's scope filter for the tile's source is ANDed in; one the source cannot
 *   take is refused (SCOPE_UNFIT).
 * - A filter pick applies to the tiles that can read its control's field, the first of the
 *   fields the control names that the tile's source reads, and is reported as dropped on the
 *   others. A filter for each source applies to the tiles of the sources it names. A widget
 *   that keeps its own filters (`keepFilters`) takes no filter pick.
 * - The date range is the first present of: the widget keeping its own, the viewer's pick,
 *   the dashboard's, the query's.
 * - The lock is returned apart from the query, so nothing that edits the query can remove it.
 */
export function composeTile(input: TileInput): ComposedTile {
	const { model, doc } = input;
	const { widget, stored } = tileOf(doc, input.widgetId, input.queryName ?? "main");
	const { wire, aliasToId } = toWire(stored);
	const picked = readPicks(doc, input.picks ?? {});
	// A widget that keeps its own filters takes none of the viewer's filter picks.
	const fits =
		widget.display?.keepFilters === true ? [] : pickedFilters(model, wire.source, picked);
	const applied = new Set(fits.map((p) => p.id));
	const writers = new Set(picked.filters.flatMap((p) => ("bySource" in p ? [p.id] : [])));
	const own = [
		...(wire.filters === undefined ? [] : [wire.filters]),
		...scopeFilters(model, doc, wire.source),
	];
	const range =
		wire.time === undefined ? undefined : rangeFor(widget, doc, picked.range, input.policy ?? {});
	const lock = documentLock(doc);
	const dropped = picked.filters.filter((p) => !applied.has(p.id)).map((p) => p.id);
	return {
		widget,
		query: withParts(wire, [...own, ...fits.map((p) => p.filter)], range),
		unpicked: withParts(wire, own, range),
		picked: fits.map((p) => p.filter),
		written: fits.filter((p) => writers.has(p.id)).map((p) => p.filter),
		lock,
		aliasToId,
		coverage: { applied: fits.map((p) => p.id), dropped },
	};
}
