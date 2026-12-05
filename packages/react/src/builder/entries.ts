import type { DurationUnit, EntryId, StoredQuery } from "@derive-to/dashboards-core";
import { type BuilderState, withQuery } from "./base";
import type { Meta } from "./labels";
import { statisticsOf } from "./options";

/**
 * The builder's changes to what a query already has: a measure's own name and place, the order
 * of the rows and how many are kept, and the widget's description.
 */

/** Names a measure in the person's words; an empty name goes back to the field's own. */
export function renameMeasure(
	meta: Meta,
	state: BuilderState,
	id: EntryId,
	label: string,
): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const measures = query.measures.map((m) => {
		if (m.id !== id) return m;
		const { label: _was, ...plain } = m;
		return label.trim() === "" ? plain : { ...plain, label };
	});
	return withQuery(meta, state, { ...query, measures });
}

/**
 * Makes a measure another statistic of its quantity (the median for the average): its name,
 * filter and format stay. Only a statistic of the same quantity in the same source is taken.
 */
export function setStatistic(
	meta: Meta,
	state: BuilderState,
	id: EntryId,
	member: string,
): BuilderState {
	const query = state.query;
	const source = meta.sources.find((s) => s.name === query?.source);
	if (query === undefined || source === undefined) return state;
	const measures = query.measures.map((m) => {
		if (m.id !== id) return m;
		const same = statisticsOf(source, m.measure).some((s) => s.id === member);
		return same ? { ...m, measure: member } : m;
	});
	return withQuery(meta, state, { ...query, measures });
}

/** The most decimal places a person can ask for. */
export const PLACES_MOST = 6;

/**
 * How a measure's values are written: the decimal places and, for a duration, the unit. Each
 * left out, or out of range, goes back to what the library chooses.
 */
export function writeMeasure(
	meta: Meta,
	state: BuilderState,
	id: EntryId,
	change: { places?: number | undefined; durationUnit?: DurationUnit | undefined },
): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const measures = query.measures.map((m) => {
		if (m.id !== id) return m;
		const { places: _places, durationUnit: _unit, ...plain } = m;
		const next = { places: m.places, durationUnit: m.durationUnit, ...change };
		// A count past the ends is the nearest end: six places at most, and none below none.
		const places =
			next.places === undefined || !Number.isFinite(next.places)
				? undefined
				: Math.min(PLACES_MOST, Math.max(0, Math.round(next.places)));
		return {
			...plain,
			...(places === undefined ? {} : { places }),
			...(next.durationUnit === undefined ? {} : { durationUnit: next.durationUnit }),
		};
	});
	return withQuery(meta, state, { ...query, measures });
}

/** Names a group's column in the person's words; an empty name goes back to the field's own. */
export function renameGroup(
	meta: Meta,
	state: BuilderState,
	id: EntryId,
	label: string,
): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const dimensions = (query.dimensions ?? []).map((d) => {
		if (d.id !== id) return d;
		const { label: _was, ...plain } = d;
		return label.trim() === "" ? plain : { ...plain, label };
	});
	return withQuery(meta, state, { ...query, dimensions });
}

/** Moves a measure to another place among the measures: the first one leads the tile. */
export function moveMeasure(
	meta: Meta,
	state: BuilderState,
	id: EntryId,
	to: number,
): BuilderState {
	const query = state.query;
	const from = query?.measures.findIndex((m) => m.id === id) ?? -1;
	if (query === undefined || from < 0 || to < 0 || to >= query.measures.length) return state;
	const measures = [...query.measures];
	const [moved] = measures.splice(from, 1);
	if (moved === undefined) return state;
	measures.splice(to, 0, moved);
	return withQuery(meta, state, { ...query, measures });
}

/** The one entry the rows are in order of, and which way; none goes back to the tile's own order. */
export type RowOrder = { by: EntryId; dir: "asc" | "desc" };

/** The order the builder edits: the query's first. */
export const rowOrderOf = (query: StoredQuery | undefined): RowOrder | undefined => {
	const first = query?.order?.[0];
	return first === undefined ? undefined : { by: first.by, dir: first.dir };
};

/** Puts the rows in order of one entry, or (with none) back in the tile's own order. */
export function setOrder(
	meta: Meta,
	state: BuilderState,
	order: RowOrder | undefined,
): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const { order: was, ...without } = query;
	// The builder edits the first order; any after it (written in code) is kept behind it.
	const [first, ...later] = was ?? [];
	if (order === undefined)
		return withQuery(meta, state, later.length === 0 ? without : { ...without, order: later });
	const id = first?.id ?? "o1";
	return withQuery(meta, state, { ...without, order: [{ id, ...order }, ...later] });
}

/** The most rows a query may ask to keep. */
export const ROWS_MOST = 10_000;

/** Keeps the first rows only (at most `ROWS_MOST`), or (with none) every row. */
export function setLimit(meta: Meta, state: BuilderState, limit: number | undefined): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const { limit: _was, ...without } = query;
	const kept = limit !== undefined && Number.isInteger(limit) && limit >= 1;
	return withQuery(meta, state, kept ? { ...without, limit: Math.min(limit, ROWS_MOST) } : without);
}

/** The line under the tile's title that says what it shows; empty removes it. */
export function setDescription(
	_meta: Meta,
	state: BuilderState,
	description: string,
): BuilderState {
	const { description: _was, ...rest } = state;
	return description === "" ? rest : { ...rest, description };
}
