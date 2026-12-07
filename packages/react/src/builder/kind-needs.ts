import type { StoredQuery } from "@derive-to/dashboards-core";
import { grainFor } from "./ranges";

// What a chart kind draws from. A line of one value is one bar, and a heatmap of one field one
// row: a kind picked for a query that lacks what it draws from looks like a chart that did not
// work. So the builder gives a lone value its dates where the kind runs over time, and for
// anything else says what the kind still asks for, with what would give it one press away.

/**
 * What a kind still asks of a query before it draws what its name says: dates to run along
 * (`time`), the whole period where it has no time axis (`whole`), a field whose values it
 * compares (`split`), a second field to cross the first with (`cross`), steps (`steps`: a
 * second value, or a field whose values are the steps), or more values (`values`: a scatter
 * places each record by one value across and one up; an interval draws an estimate between a
 * low and a high).
 */
export type Need = "time" | "whole" | "split" | "cross" | "steps" | "values";

/** The kinds that draw a value over time. */
const OVER_TIME: ReadonlySet<string> = new Set(["line", "area", "multiples"]);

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

/** How a kind's need is read from a query's shape. */
type Rule = (shape: Shape) => Need | undefined;

/** A value with nothing to set it beside: no field, no periods. */
const lone = (shape: Shape) => shape.groups === 0 && !shape.timed;

/** What a kind that runs over time asks for: its dates, or a field where it has none. */
function overTimeNeed(shape: Shape): Need | undefined {
	if (shape.timed) return undefined;
	if (shape.dated) return "time";
	return shape.groups === 0 ? "split" : undefined;
}

/** What small multiples ask for: as any kind over time, then a series for each small chart. */
const multiplesNeed: Rule = (shape) =>
	overTimeNeed(shape) ??
	(shape.timed && shape.groups === 0 && shape.values < 2 ? "split" : undefined);

/** What a kind that compares a field's values, or periods, asks for: one value alone is one bar or one row. */
const comparesNeed: Rule = (shape) => (lone(shape) ? "split" : undefined);

/** What a heatmap asks for: two things to cross, a field with another or with periods. */
const crossNeed: Rule = (shape) => (shape.groups + Number(shape.timed) < 2 ? "cross" : undefined);

/**
 * What a kind of a field's values over the whole period asks for (a parts bar, records, a row
 * for each value): the whole period, since it has no time axis, then the field.
 */
function wholeFieldNeed(shape: Shape): Need | undefined {
	if (shape.timed) return "whole";
	return shape.groups === 0 ? "split" : undefined;
}

/** What a scatter asks for: as a kind of a field's values over the whole period, then a second value. */
const scatterNeed: Rule = (shape) =>
	wholeFieldNeed(shape) ?? (shape.values < 2 ? "values" : undefined);

/**
 * What an interval chart asks for: as a kind of a field's values over the whole period, then
 * three values: the estimate, and the low and high it is drawn between, which the options name.
 */
const intervalNeed: Rule = (shape) =>
	wholeFieldNeed(shape) ?? (shape.values < 3 ? "values" : undefined);

/** What a funnel asks for: the whole period, since it has no time axis, then steps. */
function funnelNeed(shape: Shape): Need | undefined {
	if (shape.timed) return "whole";
	return shape.groups === 0 && shape.values < 2 ? "steps" : undefined;
}

/** What a kind of links asks for: the whole period, since it has no time axis, then two fields, from and to. */
function linksNeed(shape: Shape): Need | undefined {
	if (shape.timed) return "whole";
	return shape.groups < 2 ? "cross" : undefined;
}

/**
 * What a calendar asks for: its dates by day. With no dates it draws bars, and split or of
 * several values it draws lines: no offer of the builder's takes a field or a value away, so it
 * asks for neither, and its words say what it draws.
 */
const calendarNeed: Rule = (shape) => (shape.dated && !shape.daily ? "time" : undefined);

/**
 * What each kind asks of a query, by kind. A kind not here asks for nothing: a number, a
 * table, a kind of the host's own.
 */
const NEEDS: ReadonlyMap<string, Rule> = new Map([
	["line", overTimeNeed],
	["area", overTimeNeed],
	["multiples", multiplesNeed],
	["bar", comparesNeed],
	["list", comparesNeed],
	["heatmap", crossNeed],
	["parts", wholeFieldNeed],
	["density", wholeFieldNeed],
	["scatter", scatterNeed],
	["slope", wholeFieldNeed],
	["interval", intervalNeed],
	["funnel", funnelNeed],
	["chord", linksNeed],
	["loom", linksNeed],
	["calendar", calendarNeed],
]);

/** What the kind still asks of the query; none when it has what it draws from, or there is no query yet. */
export function needOf(kind: string, query: StoredQuery | undefined): Need | undefined {
	return query === undefined ? undefined : NEEDS.get(kind)?.(shapeOf(query));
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
