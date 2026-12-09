// Local answers, part two: the slices a tab needs and the tile each answers, and a tile's query
// and picks as a slice reads them. Tiles share a slice where they read the same rows: one
// source, one clock, the same filters of their own, and the same fields whose groups do not add
// up. A slice also holds the fields of the dashboard's filter controls, so a pick is a filter
// over rows already in the browser.

import type { Doc } from "../document/types";
import { parseMemberId, resolveDimension } from "../model/member";
import type { Model } from "../model/types";
import { composeTile, controlFields, pickField, pickFilters } from "../query/compose-tile";
import type { WireFilter } from "../query/filter";
import type { Calendar, Picks, WireQuery } from "../query/types";
import { formatTextTime } from "../time/instant";
import type { Span } from "../time/range";
import type { Moment } from "../time/temporal";
import { canonical } from "../value/canonical";
import { type Column, localFit, MOST_FIELDS, type Slice, type Unfit } from "./slice";

/** A tile of the tab: the slice that answers it, or why the server does. */
export type TilePlan =
	| { widgetId: string; slice: number }
	| { widgetId: string; unfit: Unfit | "compose" };

export type LocalPlan = { tiles: readonly TilePlan[]; slices: readonly Slice[] };

const MOST_COLUMNS = 20;

/** The picks of the document's date controls alone: a filter pick is read over the slice. */
function datePicks(doc: Doc, picks: Picks): Picks {
	const dated = new Set(doc.controls.filter((c) => c.kind === "date_range").map((c) => c.id));
	return Object.fromEntries(Object.entries(picks).filter(([id]) => dated.has(id)));
}

/**
 * A tile's query as a slice reads it, the filter picks apart: composed with the date picks alone,
 * and the filters the other picks add. The same composition the server runs (`composeTile`).
 */
export function tileForSlice(
	model: Model,
	doc: Doc,
	widgetId: string,
	picks: Picks = {},
): { query: WireQuery; picked: WireFilter[] } {
	const { query } = composeTile({ model, doc, widgetId, picks: datePicks(doc, picks) });
	const picked = pickFilters(model, doc, query.source, picks).map((p) => p.filter);
	return { query, picked };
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
	dimensions: string[];
	controls: string[];
	columns: Column[];
	span: Span;
};

const columnKey = (c: Column) => canonical({ measure: c.measure, filter: c.filter ?? null });

/** A family with one more tile's needs, or none where one read would take too many. */
function widened(
	f: Family,
	fit: { dimensions: readonly string[]; columns: readonly Column[]; span: Span },
	most: number,
) {
	const dimensions = [...new Set([...f.dimensions, ...fit.dimensions])];
	const keys = new Set(f.columns.map(columnKey));
	const columns = [...f.columns, ...fit.columns.filter((c) => !keys.has(columnKey(c)))];
	if (dimensions.length > most || columns.length > MOST_COLUMNS) return undefined;
	const span = {
		from: fit.span.from < f.span.from ? fit.span.from : f.span.from,
		to: fit.span.to > f.span.to ? fit.span.to : f.span.to,
	};
	return { ...f, dimensions, columns, span };
}

/**
 * The slices a tab's tiles need under the current picks, and the slice each tile reads, or why
 * the server answers it. `other` says whether a source's host gives Other; `fields` is the
 * most fields the host groups one read by, besides the day, where it is fewer than a query's.
 */
export function planLocal(a: {
	model: Model;
	doc: Doc;
	widgets: readonly string[];
	picks?: Picks;
	now: Moment;
	calendar: Calendar;
	other?: (source: string) => boolean;
	fields?: number;
}): LocalPlan {
	const most = Math.min(MOST_FIELDS, a.fields ?? MOST_FIELDS);
	const families = new Map<string, Family[]>();
	const placed: { widgetId: string; family?: Family; unfit?: Unfit | "compose" }[] = [];
	for (const widgetId of a.widgets) {
		let query: WireQuery;
		try {
			query = tileForSlice(a.model, a.doc, widgetId, a.picks).query;
		} catch {
			placed.push({ widgetId, unfit: "compose" });
			continue;
		}
		const fit = localFit(a.model, query, {
			now: a.now,
			calendar: a.calendar,
			other: a.other?.(query.source) ?? true,
		});
		if ("unfit" in fit) {
			placed.push({ widgetId, unfit: fit.unfit });
			continue;
		}
		const clock = query.time?.dimension ?? "";
		const key = canonical({
			source: query.source,
			clock,
			filters: query.filters ?? null,
			overlapping: [...fit.overlapping].toSorted(),
		});
		const kin = families.get(key) ?? [];
		let family: Family | undefined;
		for (const [i, f] of kin.entries()) {
			const wider = widened(f, fit, most);
			if (wider !== undefined) {
				kin[i] = wider;
				family = wider;
				for (const p of placed) if (p.family === f) p.family = wider;
				break;
			}
		}
		if (family === undefined) {
			if (fit.dimensions.length > most) {
				placed.push({ widgetId, unfit: "wide" });
				continue;
			}
			family = {
				source: query.source,
				clock,
				filters: query.filters,
				dimensions: [...fit.dimensions],
				controls: controlFieldsOn(a.model, a.doc, query.source),
				columns: [...fit.columns],
				span: fit.span,
			};
			kin.push(family);
		}
		families.set(key, kin);
		placed.push({ widgetId, family });
	}
	const all = [...families.values()].flat();
	const slices = all.map((f): Slice => {
		// The controls' fields fill what room the tiles' own leave, in the bar's order.
		const extra = f.controls.filter((c) => !f.dimensions.includes(c));
		const fields = [...f.dimensions, ...extra].slice(0, Math.max(most, f.dimensions.length));
		return {
			source: f.source,
			clock: f.clock,
			...(f.filters === undefined ? {} : { filters: f.filters }),
			fields,
			columns: f.columns,
			range: { from: formatTextTime(f.span.from), to: formatTextTime(f.span.to) },
		};
	});
	const tiles = placed.map(
		(p): TilePlan =>
			p.family === undefined
				? { widgetId: p.widgetId, unfit: p.unfit ?? "compose" }
				: { widgetId: p.widgetId, slice: all.indexOf(p.family) },
	);
	return { tiles, slices };
}
