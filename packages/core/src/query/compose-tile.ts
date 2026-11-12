import type { Doc, Widget } from "../document/types";
import { EngineError } from "../error/refusal";
import { resolveDimension } from "../model/member";
import type { Model } from "../model/types";
import type { Primitive } from "../types/primitives";
import { type CompositionPolicy, DEFAULT_COMPOSITION_POLICY, type LockEntry } from "./compose";
import { stripIds, type WireFilter } from "./filter";
import { toWire } from "./to-wire";
import type {
	Control,
	DateRange,
	EntryId,
	Picks,
	ScopeCoverage,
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
	/** The dashboard's lock entries; they travel apart from the query. */
	lock: readonly LockEntry[];
	aliasToId: Record<string, EntryId>;
	coverage: ScopeCoverage;
};

const refuse = (code: "TILE_UNKNOWN" | "PICK_INVALID" | "SCOPE_UNFIT", message: string): never => {
	throw new EngineError(code, message);
};

function isDateRange(pick: Picks[string]): pick is DateRange {
	return typeof pick === "object" && pick !== null && ("last" in pick || "from" in pick);
}

function filterPick(
	control: Extract<Control, { kind: "filter" }>,
	pick: Picks[string],
): WireFilter {
	if (typeof pick !== "object" || pick === null || !("op" in pick)) {
		return refuse("PICK_INVALID", `The pick for "${control.id}" is not a filter.`);
	}
	const allowed = Array.isArray(control.values) ? control.values : undefined;
	const badValue = pick.values.find(
		(v: Primitive) => allowed !== undefined && !allowed.includes(v),
	);
	if (
		!control.ops.includes(pick.op) ||
		badValue !== undefined ||
		(!control.multi && pick.values.length > 1)
	) {
		return refuse("PICK_INVALID", `The pick for "${control.id}" is not one the control allows.`);
	}
	return { member: control.member, op: pick.op, values: pick.values };
}

type Picked = { range?: DateRange; filters: { id: string; filter: WireFilter }[] };

/** Every pick checked against the document's controls; an unknown control is refused. */
function readPicks(doc: Doc, picks: Picks): Picked {
	const out: Picked = { filters: [] };
	for (const [id, pick] of Object.entries(picks)) {
		const control =
			doc.controls.find((c) => c.id === id) ??
			refuse("PICK_INVALID", `There is no control "${id}".`);
		if (control.kind === "date_range") {
			out.range = isDateRange(pick)
				? pick
				: refuse("PICK_INVALID", `The pick for "${id}" is not a date range.`);
		} else if (control.kind === "filter") {
			out.filters.push({ id, filter: filterPick(control, pick) });
		} else {
			refuse("PICK_INVALID", `The control "${id}" takes no pick yet.`);
		}
	}
	return out;
}

function rangeFor(
	widget: Widget,
	doc: Doc,
	picked: Picked,
	policy: CompositionPolicy,
): DateRange | undefined {
	const order = policy.datePrecedence ?? DEFAULT_COMPOSITION_POLICY.datePrecedence;
	const candidates = {
		widget_keep: widget.display?.["keepDateRange"] === true ? null : undefined,
		viewer: picked.range,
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

/**
 * Composes one tile, by the written rules:
 *
 * - The dashboard's scope filter for the tile's source is ANDed in; one the source cannot
 *   take is refused (SCOPE_UNFIT).
 * - A filter pick applies to the tiles that can read its member and is reported as dropped
 *   on the others.
 * - The date range is the first present of: the widget keeping its own, the viewer's pick,
 *   the dashboard's, the query's.
 * - The lock is returned apart from the query, so nothing that edits the query can remove it.
 */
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
	const [only, ...more] = parts;
	const filters = only === undefined ? {} : { filters: more.length === 0 ? only : { all: parts } };
	const time =
		wire.time === undefined || range === undefined ? {} : { time: { ...wire.time, range } };
	return { ...wire, ...filters, ...time };
}

function tileOf(
	doc: Doc,
	widgetId: string,
	queryName: string,
): { widget: Widget; stored: StoredQuery } {
	const widget =
		doc.widgets[widgetId] ?? refuse("TILE_UNKNOWN", `There is no widget "${widgetId}".`);
	const stored =
		widget.queries[queryName] ?? refuse("TILE_UNKNOWN", `The widget has no query "${queryName}".`);
	return { widget, stored };
}

/**
 * Composes one tile, by the written rules:
 *
 * - The dashboard's scope filter for the tile's source is ANDed in; one the source cannot
 *   take is refused (SCOPE_UNFIT).
 * - A filter pick applies to the tiles that can read its member and is reported as dropped
 *   on the others.
 * - The date range is the first present of: the widget keeping its own, the viewer's pick,
 *   the dashboard's, the query's.
 * - The lock is returned apart from the query, so nothing that edits the query can remove it.
 */
export function composeTile(input: TileInput): ComposedTile {
	const { model, doc } = input;
	const { widget, stored } = tileOf(doc, input.widgetId, input.queryName ?? "main");
	const { wire, aliasToId } = toWire(stored);
	const picked = readPicks(doc, input.picks ?? {});
	const fits = picked.filters.filter((p) => filterFits(model, wire.source, p.filter));
	const parts = [
		...(wire.filters === undefined ? [] : [wire.filters]),
		...scopeFilters(model, doc, wire.source),
		...fits.map((p) => p.filter),
	];
	const range =
		wire.time === undefined ? undefined : rangeFor(widget, doc, picked, input.policy ?? {});
	const lock = (doc.scope.lock ?? []).map(({ id: _id, filter, ...entry }) => ({
		...entry,
		filter: stripIds(filter),
	}));
	const dropped = picked.filters.filter((p) => !fits.includes(p)).map((p) => p.id);
	return {
		widget,
		query: withParts(wire, parts, range),
		lock,
		aliasToId,
		coverage: { applied: fits.map((p) => p.id), dropped },
	};
}
