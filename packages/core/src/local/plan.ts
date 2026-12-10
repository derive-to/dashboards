// Local answers, part two: the slices a tab needs and the tile each answers. Tiles share a slice
// where they read the same rows: one source, one clock, the same filters the server reads (their
// own, the dashboard's, and the viewer's conditions the browser cannot read), and the same fields
// whose groups do not add up. A slice holds the fields the viewer filters on first, then those
// of the dashboard's filter controls, so a pick is a filter over rows already in the browser.

import type { Doc } from "../document/types";
import { parseMemberId, resolveDimension } from "../model/member";
import type { Model } from "../model/types";
import type { CompositionPolicy } from "../query/compose";
import { composeTile, controlFields, pickField } from "../query/compose-tile";
import { stripIds, type WireFilter } from "../query/filter";
import type { Calendar, Picks, WireQuery } from "../query/types";
import { formatTextTime } from "../time/instant";
import type { Span } from "../time/range";
import type { Moment } from "../time/temporal";
import { canonical } from "../value/canonical";
import {
	andOf,
	type Column,
	localFit,
	MOST_FIELDS,
	type Slice,
	splitPicked,
	type Unfit,
} from "./slice";

/** A tile of the tab: the slice that answers it, or why the server does. */
export type TilePlan =
	| { widgetId: string; slice: number }
	| { widgetId: string; unfit: Unfit | "compose" };

export type LocalPlan = { tiles: readonly TilePlan[]; slices: readonly Slice[] };

const MOST_COLUMNS = 20;

/**
 * A tile as a slice reads it: composed as the server composes it (`composeTile`), its query
 * without the viewer's filter picks, and the filters they add.
 */
export function tileForSlice(
	model: Model,
	doc: Doc,
	widgetId: string,
	at: { picks?: Picks; policy?: CompositionPolicy } = {},
): { query: WireQuery; picked: readonly WireFilter[] } {
	const { picks = {}, policy } = at;
	const composed = composeTile({ model, doc, widgetId, picks, ...(policy && { policy }) });
	return { query: composed.unpicked, picked: composed.picked };
}

/** A filter control's field on a source, where a slice can hold it: own, of plain values, adding up. */
function controlFieldsOn(model: Model, doc: Doc, source: string): string[] {
	const holds = (id: string) => {
		if (parseMemberId(id)?.join !== undefined) return false;
		const def = resolveDimension(model, source, id)?.dimension;
		return (
			def !== undefined && def.kind !== "time" && def.params === undefined && def.total !== false
		);
	};
	return doc.controls.flatMap((c) => {
		if (c.kind !== "filter") return [];
		const field = pickField(controlFields(c), source, holds);
		return field === undefined ? [] : [field];
	});
}

type Family = {
	source: string;
	clock: string;
	filters: WireFilter | undefined;
	/** The tiles' own dimensions: every one is in the slice. */
	dimensions: string[];
	/** The fields the viewer filters on, then the controls': in the slice as room allows. */
	wanted: string[];
	columns: Column[];
	span: Span;
};

type Need = { dimensions: readonly string[]; columns: readonly Column[]; span: Span };

const columnKey = (c: Column) => canonical({ measure: c.measure, filter: c.filter ?? null });

/** A family with one more tile's needs, or none where one read would take too many. */
function widened(f: Family, need: Need, most: number): Family | undefined {
	const dimensions = [...new Set([...f.dimensions, ...need.dimensions])];
	const keys = new Set(f.columns.map(columnKey));
	const columns = [...f.columns, ...need.columns.filter((c) => !keys.has(columnKey(c)))];
	if (dimensions.length > most || columns.length > MOST_COLUMNS) return undefined;
	const span = {
		from: need.span.from < f.span.from ? need.span.from : f.span.from,
		to: need.span.to > f.span.to ? need.span.to : f.span.to,
	};
	return { ...f, dimensions, columns, span };
}

/**
 * Which tiles read the same rows: one source and clock, the same filters the server reads into
 * the slice (the tile's own, and the picks' conditions the browser cannot read), and the same
 * fields whose groups do not add up. The key, and the parts of it a new family starts from.
 */
function familyOf(
	model: Model,
	query: WireQuery,
	picked: readonly WireFilter[],
	overlapping: readonly string[],
) {
	const split = splitPicked(model, query.source, picked);
	const filters = andOf([...(query.filters === undefined ? [] : [query.filters]), ...split.base]);
	const clock = query.time?.dimension ?? "";
	const sorted = [...overlapping].toSorted();
	const key = canonical({ source: query.source, clock, filters: filters ?? null, sorted });
	return { split, filters, clock, key };
}

/**
 * The first family of `kin` that takes one more tile's needs, widened, in its place: the fields
 * this tile's viewer filters on come before those the slice wanted already. None where none can.
 */
function joinFamily(
	kin: Family[],
	need: Need,
	filtered: readonly string[],
	most: number,
): { was: Family; now: Family } | undefined {
	for (const [i, was] of kin.entries()) {
		const wider = widened(was, need, most);
		if (wider === undefined) continue;
		const now = { ...wider, wanted: [...filtered, ...was.wanted] };
		kin[i] = now;
		return { was, now };
	}
	return undefined;
}

/** Whether a filter reaches through a join: a member one join away, or `some` and `none`. */
const throughJoin = (filter: WireFilter): boolean => {
	if ("all" in filter) return filter.all.some(throughJoin);
	if ("any" in filter) return filter.any.some(throughJoin);
	if ("not" in filter) return throughJoin(filter.not);
	if ("some" in filter || "none" in filter) return true;
	return parseMemberId(filter.member)?.join !== undefined;
};

/**
 * Whether the browser composes a tile on `source` as the server does: no control, dashboard
 * filter or pick reaches through a join, which the client's model does not hold.
 */
const heldHere = (model: Model, doc: Doc, source: string, picked: readonly WireFilter[]) =>
	controlsHeld(model, doc, source) && !picked.some((f) => throughJoin(f));

/**
 * Whether the browser applies each filter control on a source as the server does: the field a
 * pick narrows the source by (`pickField`) is the source's own, which the client's model holds.
 */
function controlsHeld(model: Model, doc: Doc, source: string): boolean {
	const reads = (id: string) => resolveDimension(model, source, id) !== undefined;
	const scoped = doc.scope.bySource[source];
	if (scoped !== undefined && throughJoin(stripIds(scoped))) return false;
	return doc.controls.every((c) => {
		if (c.kind !== "filter") return true;
		const field = pickField(controlFields(c), source, reads);
		return field === undefined || parseMemberId(field)?.join === undefined;
	});
}

/** The slice a family reads: its tiles' dimensions, then the wanted fields as room allows. */
function sliceOf(f: Family, most: number): Slice {
	const extra = [...new Set(f.wanted)].filter((c) => !f.dimensions.includes(c));
	const fields = [...f.dimensions, ...extra].slice(0, Math.max(most, f.dimensions.length));
	return {
		source: f.source,
		clock: f.clock,
		...(f.filters === undefined ? {} : { filters: f.filters }),
		fields,
		columns: f.columns,
		range: { from: formatTextTime(f.span.from), to: formatTextTime(f.span.to) },
	};
}

/**
 * The slices a tab's tiles need under the current picks, and the slice each tile reads, or why
 * the server answers it. `other` says whether a source's host gives Other; `groups` is the most
 * groups one of a source's host's reads takes, the day among them, where it takes fewer than a
 * query may give (`QueryProvider.groups`).
 */
export function planLocal(a: {
	model: Model;
	doc: Doc;
	widgets: readonly string[];
	picks?: Picks;
	now: Moment;
	calendar: Calendar;
	other?: (source: string) => boolean;
	groups?: (source: string) => number | undefined;
	/** How the host composes a tile (`DashOptions.compose`): the same rule the server runs. */
	policy?: CompositionPolicy;
}): LocalPlan {
	const mostOn = (source: string) => {
		const groups = a.groups?.(source);
		return Math.min(MOST_FIELDS, groups === undefined ? MOST_FIELDS : groups - 1);
	};
	const families = new Map<string, Family[]>();
	const placed: { widgetId: string; family?: Family; unfit?: Unfit | "compose" }[] = [];
	const place = (widgetId: string, query: WireQuery, picked: readonly WireFilter[]) => {
		const other = a.other?.(query.source) ?? true;
		const fit = localFit(a.model, query, { now: a.now, calendar: a.calendar, other });
		if ("unfit" in fit) return placed.push({ widgetId, unfit: fit.unfit });
		if (!heldHere(a.model, a.doc, query.source, picked))
			return placed.push({ widgetId, unfit: "dimension" });
		const { split, filters, clock, key } = familyOf(a.model, query, picked, fit.overlapping);
		const most = mostOn(query.source);
		const kin = families.get(key) ?? [];
		families.set(key, kin);
		const joined = joinFamily(kin, fit, split.fields, most);
		if (joined !== undefined) {
			for (const p of placed) if (p.family === joined.was) p.family = joined.now;
			return placed.push({ widgetId, family: joined.now });
		}
		if (fit.dimensions.length > most) return placed.push({ widgetId, unfit: "wide" });
		const wanted = [...split.fields, ...controlFieldsOn(a.model, a.doc, query.source)];
		const family: Family = {
			source: query.source,
			clock,
			filters,
			wanted,
			span: fit.span,
			dimensions: [...fit.dimensions],
			columns: [...fit.columns],
		};
		kin.push(family);
		return placed.push({ widgetId, family });
	};
	for (const widgetId of a.widgets) {
		let tile: { query: WireQuery; picked: readonly WireFilter[] };
		try {
			tile = tileForSlice(a.model, a.doc, widgetId, {
				...(a.picks && { picks: a.picks }),
				...(a.policy && { policy: a.policy }),
			});
		} catch {
			placed.push({ widgetId, unfit: "compose" });
			continue;
		}
		place(widgetId, tile.query, tile.picked);
	}
	const all = [...families.values()].flat();
	const tiles = placed.map(
		(p): TilePlan =>
			p.family === undefined
				? { widgetId: p.widgetId, unfit: p.unfit ?? "compose" }
				: { widgetId: p.widgetId, slice: all.indexOf(p.family) },
	);
	return { tiles, slices: all.map((f) => sliceOf(f, mostOn(f.source))) };
}
