// Local answers, part two: the slices a tab needs and the tile each answers. Tiles share a slice
// where they read the same rows: one source, one clock, the same filters the server reads (their
// own, the dashboard's, and the viewer's conditions the browser cannot read), and the same fields
// whose groups do not add up. A slice holds the fields the viewer filters on first, then those
// of the dashboard's filter controls, so a pick is a filter over rows already in the browser.

import { type SharedDisplay, sharedDisplay } from "../document/display";
import type { Doc } from "../document/types";
import { isOnSource, parseMemberId, resolveDimension } from "../model/member";
import type { Model } from "../model/types";
import type { CompositionPolicy } from "../query/compose";
import { composeTile, controlFields, pickField } from "../query/compose-tile";
import { andOf, stripIds, type WireFilter } from "../query/filter";
import type { Calendar, Picks, WireQuery } from "../query/types";
import { formatTextTime } from "../time/instant";
import { requestInstant, type Span } from "../time/range";
import type { Moment } from "../time/temporal";
import { canonical } from "../value/canonical";
import {
	type Column,
	columnKey,
	type Fit,
	holdable,
	localFit,
	MOST_COLUMNS,
	MOST_FIELDS,
	type Slice,
	splitPicked,
	type Unfit,
} from "./slice";

/**
 * A tile of the tab: the slice that answers it, or why the server does. `unheld` names the
 * filter controls whose pick the browser cannot apply to it as the server does (a field through
 * a join, or one the viewer may not read): with a pick on one, the server answers the tile.
 * `picked` marks a tile that is the server's only under these picks: with none, a slice would
 * answer it, so a client reads slices again when the picks change.
 */
export type TilePlan =
	| { widgetId: string; slice: number; unheld?: readonly string[] }
	| { widgetId: string; unfit: Unfit; picked?: true };

export type LocalPlan = {
	tiles: readonly TilePlan[];
	slices: readonly Slice[];
	/** The measures the tiles answered from slices name: what a client's model holds of them. */
	measures: readonly string[];
};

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

/**
 * A filter control's field on a source, where a slice can hold it (`holdable`) and the viewer
 * may read it (a slice with a field they may not is refused whole).
 */
function controlFieldsOn(model: Model, doc: Doc, source: string, reads: Reads): string[] {
	const holds = (id: string) => reads(id) && holdable(model, source, id);
	return doc.controls.flatMap((c) => {
		if (c.kind !== "filter") return [];
		const field = pickField(controlFields(c), source, holds);
		return field === undefined ? [] : [field];
	});
}

/** Whether the viewer may read a member (the host's access rules); every member where not said. */
type Reads = (member: string) => boolean;

/**
 * The filter controls a tile on `source` cannot take a pick of in the browser: one of the
 * control's fields on that source is through a join or not the viewer's to read, so the client's
 * model does not hold it, and the pick would narrow by another field or by none.
 */
function unheldOn(model: Model, doc: Doc, source: string, reads: Reads): string[] {
	const away = (id: string) =>
		isOnSource(id, source) &&
		resolveDimension(model, source, id) !== undefined &&
		(parseMemberId(id)?.join !== undefined || !reads(id));
	return doc.controls.flatMap((c) =>
		c.kind === "filter" && controlFields(c).some((id) => away(id)) ? [c.id] : [],
	);
}

/** Every filter control's fields: what a server asks the viewer's access of before it plans. */
export const controlMembers = (doc: Doc): string[] =>
	doc.controls.flatMap((c) => (c.kind === "filter" ? controlFields(c) : []));

/**
 * The instant a tab's slices are read at, in epoch milliseconds: now floored as every read floors
 * it (`requestInstant`), so a slice, the tiles planned on it and a tile the server answers in the
 * same quantum share one clock.
 */
export const sliceInstant = (now: Moment, quantumSeconds: number): number =>
	Number(requestInstant(now, quantumSeconds) / 1000n);

type Family = {
	source: string;
	clock: string;
	filters: WireFilter | undefined;
	/** The tiles' own dimensions, then the fields the viewer's picks narrow by: every one is in the slice. */
	dimensions: string[];
	/** The controls' fields: in the slice as room allows, for the next pick. */
	wanted: string[];
	columns: Column[];
	span: Span;
};

/** What one tile asks of a slice: its dimensions and the fields its picks narrow by, its columns, its days. */
type Need = { dimensions: readonly string[]; columns: readonly Column[]; span: Span };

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
 * the slice (the tile's own, and the picks' conditions the browser cannot read), the same
 * fields whose groups do not add up, and the same end where it is inside a day. The key, and the
 * parts of it a new family starts from.
 */
function familyOf(model: Model, query: WireQuery, picked: readonly WireFilter[], fit: Fit) {
	const { overlapping } = fit;
	const split = splitPicked(model, query.source, picked);
	const filters = andOf([...(query.filters === undefined ? [] : [query.filters]), ...split.base]);
	const clock = query.time?.dimension ?? "";
	const sorted = [...overlapping].toSorted();
	// Tiles that end inside a day (at now) share a slice that ends there: one widened past it
	// would hold the rest of that day, which they do not read.
	const ends = fit.partial ? formatTextTime(fit.span.to) : null;
	const key = canonical({ source: query.source, clock, filters: filters ?? null, sorted, ends });
	return { split, filters, clock, key };
}

/**
 * The first family of `kin` that takes one more tile's needs (its dimensions and the fields its
 * picks narrow by), widened, in its place. None where none can.
 */
function joinFamily(kin: readonly Family[], need: Need, most: number): Family | undefined {
	for (const family of kin) {
		const wider = widened(family, need, most);
		if (wider === undefined) continue;
		// Widened in place: every tile placed on it already reads the wider slice.
		Object.assign(family, wider);
		return family;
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
 * Whether the browser composes a tile on `source` as the server does: neither the dashboard's
 * own filter nor a pick reaches through a join, which the client's model does not hold.
 */
function heldHere(doc: Doc, source: string, picked: readonly WireFilter[]): boolean {
	const scoped = doc.scope.bySource[source];
	const joined = scoped !== undefined && throughJoin(stripIds(scoped));
	return !joined && !picked.some((f) => throughJoin(f));
}

type Planning = {
	model: Model;
	doc: Doc;
	picks: Picks;
	now: Moment;
	calendar: Calendar;
	other?: ((source: string) => boolean) | undefined;
	reads: Reads;
};

/** Whether a widget reads more than a slice holds: one query's rows, by the dashboard's days. */
const readsItsOwn = ({ calendarTimezone, compareQueries = [] }: SharedDisplay): boolean =>
	calendarTimezone !== undefined || compareQueries.length > 0;

/**
 * What a composed tile asks of a slice, and the controls it takes no pick of in the browser; or
 * why the server answers it: a slice cannot hold its rows (`localFit`), the browser would not
 * compose it as the server does (a join it does not hold), or a control it cannot apply is
 * picked (the server's, now and at every pick).
 */
function fitted(
	a: Planning,
	tile: { widgetId: string; query: WireQuery; picked: readonly WireFilter[] },
): { fit: Fit; unheld: string[] } | { unfit: Unfit } {
	const { query, picked } = tile;
	const shown = sharedDisplay(a.doc.widgets[tile.widgetId]?.display);
	if (readsItsOwn(shown)) return { unfit: "own" };
	const other = a.other?.(query.source) ?? true;
	const fit = localFit(a.model, query, { now: a.now, calendar: a.calendar, other });
	if ("unfit" in fit) return fit;
	if (!heldHere(a.doc, query.source, picked)) return { unfit: "dimension" };
	// A widget that keeps its own filters takes no filter pick: none is the server's to apply.
	const takes = shown.keepFilters !== true;
	const unheld = takes ? unheldOn(a.model, a.doc, query.source, a.reads) : [];
	return unheld.some((id) => a.picks[id] !== undefined) ? { unfit: "control" } : { fit, unheld };
}

/** Whether a tile would be answered from a slice under no picks at all: what keeps it on the server is a pick. */
function fitsUnpicked(
	a: Planning,
	widgetId: string,
	policy: CompositionPolicy | undefined,
): boolean {
	const bare = { ...a, picks: {} };
	try {
		const tile = tileForSlice(a.model, a.doc, widgetId, { ...(policy && { policy }) });
		return "fit" in fitted(bare, { widgetId, ...tile });
	} catch {
		return false;
	}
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
	/** Whether the viewer may read a filter control's field; every one where not given. */
	reads?: (member: string) => boolean;
}): LocalPlan {
	const reads = a.reads ?? (() => true);
	const planning: Planning = { ...a, picks: a.picks ?? {}, reads };
	const mostOn = (source: string) => {
		const groups = a.groups?.(source);
		return Math.min(MOST_FIELDS, groups === undefined ? MOST_FIELDS : groups - 1);
	};
	const families = new Map<string, Family[]>();
	type Placed = {
		widgetId: string;
		family?: Family;
		unheld?: readonly string[];
		unfit?: Unfit;
	};
	const placed: Placed[] = [];
	const named = new Set<string>();
	const place = (widgetId: string, query: WireQuery, picked: readonly WireFilter[]) => {
		const asked = fitted(planning, { widgetId, query, picked });
		if ("unfit" in asked) return placed.push({ widgetId, unfit: asked.unfit });
		const { fit, unheld } = asked;
		for (const m of query.measures) named.add(m.measure);
		const { split, filters, clock, key } = familyOf(a.model, query, picked, fit);
		const most = mostOn(query.source);
		const kin = families.get(key) ?? [];
		families.set(key, kin);
		// The fields the picks narrow by are needed as the tile's own are: a slice without one
		// cannot answer these picks.
		const need = { ...fit, dimensions: [...new Set([...fit.dimensions, ...split.fields])] };
		const joined = joinFamily(kin, need, most);
		if (joined !== undefined) {
			return placed.push({ widgetId, family: joined, unheld });
		}
		if (need.dimensions.length > most) return placed.push({ widgetId, unfit: "wide" });
		const wanted = controlFieldsOn(a.model, a.doc, query.source, reads);
		const family: Family = {
			source: query.source,
			clock,
			filters,
			wanted,
			span: fit.span,
			dimensions: [...need.dimensions],
			columns: [...fit.columns],
		};
		kin.push(family);
		return placed.push({ widgetId, family, unheld });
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
	// In the order of each one's first tile: the tab's first tiles' slices first (a client is sent
	// a budget of rows, the first slices first).
	const all = [...new Set(placed.flatMap((p) => (p.family === undefined ? [] : [p.family])))];
	const at = new Map(all.map((f, i) => [f, i]));
	const picked = Object.keys(planning.picks).length > 0;
	const tiles = placed.map((p): TilePlan => {
		if (p.family === undefined) {
			const unfit = p.unfit ?? "compose";
			// Under no picks a slice would answer it: the picks keep it on the server, not the tile.
			const mark =
				picked && fitsUnpicked(planning, p.widgetId, a.policy) ? { picked: true as const } : {};
			return { widgetId: p.widgetId, unfit, ...mark };
		}
		const unheld = p.unheld === undefined || p.unheld.length === 0 ? {} : { unheld: p.unheld };
		return { widgetId: p.widgetId, slice: at.get(p.family) ?? -1, ...unheld };
	});
	return { tiles, slices: all.map((f) => sliceOf(f, mostOn(f.source))), measures: [...named] };
}
