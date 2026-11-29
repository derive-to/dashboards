import type { StoredQuery } from "@derive-to/dashboards-core";
import { grainFor } from "./ranges";

// What a chart kind draws from. A line of one value is one bar, and a heatmap of one field one
// row: a kind picked for a query that lacks what it draws from looks like a chart that did not
// work. So the builder gives a lone value its dates where the kind runs over time, and for
// anything else says what the kind still asks for, with what would give it one press away.

/**
 * What a kind still asks of a query before it draws what its name says: dates to run along
 * (`time`), the whole period where it has no time axis (`whole`), a field whose values it
 * compares (`split`), a second field to cross the first with (`cross`), or steps (`steps`: a
 * second value, or a field whose values are the steps).
 */
export type Need = "time" | "whole" | "split" | "cross" | "steps";

/** The kinds that draw a value over time. */
const OVER_TIME: ReadonlySet<string> = new Set(["line", "area", "multiples"]);

/** The kinds that compare the values of a field, or periods: one value alone is one bar or one row. */
const COMPARES: ReadonlySet<string> = new Set(["bar", "list"]);

/** What of a query a kind draws from. */
function shapeOf(query: StoredQuery) {
	return {
		groups: (query.dimensions ?? []).length,
		values: query.measures.length + (query.calc ?? []).length,
		timed: query.time?.grain !== undefined,
		dated: query.time !== undefined,
		daily: query.time?.grain === "day",
	};
}

type Shape = ReturnType<typeof shapeOf>;

/** A value with nothing to set it beside: no field, no periods. */
const lone = (shape: Shape) => shape.groups === 0 && !shape.timed;

/** What a kind that runs over time asks for: its dates, a field where it has none, or a series for each small chart. */
function overTimeNeed(kind: string, shape: Shape): Need | undefined {
	if (!shape.timed) {
		if (shape.dated) return "time";
		return shape.groups === 0 ? "split" : undefined;
	}
	return kind === "multiples" && shape.groups === 0 && shape.values < 2 ? "split" : undefined;
}

/** What a funnel asks for: the whole period, since it has no time axis, then steps. */
function funnelNeed(shape: Shape): Need | undefined {
	if (shape.timed) return "whole";
	return shape.groups === 0 && shape.values < 2 ? "steps" : undefined;
}

/** The kinds that draw records, a field's values each one, over the whole period. */
const RECORDS: ReadonlySet<string> = new Set(["density", "scatter"]);

/** What a kind of records asks for: the whole period, since it has no time axis, then the field of records. */
function recordsNeed(shape: Shape): Need | undefined {
	if (shape.timed) return "whole";
	return shape.groups === 0 ? "split" : undefined;
}

/** The kinds with a row for each value of a field over the whole period, which ask as records do. */
const FIELD_ROWS: ReadonlySet<string> = new Set(["slope", "interval"]);

/** The kinds that draw what moved from the values of one field to those of another, over the whole period. */
const LINKS: ReadonlySet<string> = new Set(["chord", "loom"]);

/** What a kind of links asks for: the whole period, since it has no time axis, then two fields, from and to. */
function linksNeed(shape: Shape): Need | undefined {
	if (shape.timed) return "whole";
	return shape.groups < 2 ? "cross" : undefined;
}

/** What the other kinds ask for; none for a number, a table, or a kind of the host's own. */
function otherNeed(kind: string, shape: Shape): Need | undefined {
	if (COMPARES.has(kind)) return lone(shape) ? "split" : undefined;
	if (kind === "heatmap") return shape.groups + Number(shape.timed) < 2 ? "cross" : undefined;
	if (kind === "parts") return shape.timed ? "whole" : shape.groups === 0 ? "split" : undefined;
	if (RECORDS.has(kind)) return recordsNeed(shape);
	return kind === "funnel" ? funnelNeed(shape) : undefined;
}

/**
 * What a calendar asks for: its dates by day. With no dates it draws bars, and split or of
 * several values it draws lines: no offer of the builder's takes a field or a value away, so it
 * asks for neither, and its words say what it draws.
 */
const calendarNeed = (shape: Shape): Need | undefined =>
	shape.dated && !shape.daily ? "time" : undefined;

/** What the kind still asks of the query; none when it has what it draws from, or there is no query yet. */
export function needOf(kind: string, query: StoredQuery | undefined): Need | undefined {
	if (query === undefined) return undefined;
	const shape = shapeOf(query);
	if (kind === "calendar") return calendarNeed(shape);
	if (FIELD_ROWS.has(kind)) return recordsNeed(shape);
	if (LINKS.has(kind)) return linksNeed(shape);
	return OVER_TIME.has(kind) ? overTimeNeed(kind, shape) : otherNeed(kind, shape);
}

/**
 * The query with a grain where its kind runs over time and it holds a lone value with dates:
 * the grain its range reads best at. Asked when a person picks the kind, and when a query
 * starts under a kind already picked; never after, so a person who then asks for the whole
 * period keeps it. A query with a field is left as built: its kind then says it asks for dates.
 */
export function timedFor(kind: string, query: StoredQuery): StoredQuery {
	const time = query.time;
	if (!OVER_TIME.has(kind) || time === undefined || !lone(shapeOf(query))) return query;
	return { ...query, time: { ...time, grain: grainFor(time.range) } };
}
