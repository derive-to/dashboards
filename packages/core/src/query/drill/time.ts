import { EngineError } from "../../error/refusal";
import { resolveDimension } from "../../model/member";
import type { Model } from "../../model/types";
import { earliest, formatTextTime, latest, MICROS_PER_DAY } from "../../time/instant";
import { requestInstant, resolveRange, type Span } from "../../time/range";
import type { Moment } from "../../time/temporal";
import type { Calendar, Grain, WireQuery } from "../types";
import { trendDimension } from "./fields";
import type { DrillStep } from "./types";

/** When a request runs, as the engine resolves ranges: its `now`, zone and quantum. */
export type DrillClock = { now: Moment; calendar: Calendar; quantumSeconds: number };

const refuse = (message: string): never => {
	throw new EngineError("SELECTION_INVALID", message);
};

/** A window's instants; refused unless both ends read and `from` is before `to`. */
function windowSpan(step: { from: string; to: string }, calendar: Calendar): Span {
	const span = resolveRange(step, 0n, calendar);
	if (span === undefined || span.from >= span.to) return refuse("A time step has no span.");
	return span;
}

/**
 * The tile's range, narrowed to every time step's window: never wider than either. Without a
 * time step it is the tile's own range, with no grain and no comparison.
 */
export function drilledTime(
	model: Model,
	query: WireQuery,
	steps: readonly DrillStep[],
	clock: DrillClock,
): WireQuery["time"] {
	const buckets = steps.flatMap((s) => ("bucket" in s ? [s.bucket] : []));
	const own = query.time;
	if (buckets.length === 0)
		return own === undefined ? undefined : { dimension: own.dimension, range: own.range };
	const dimension = trendDimension(model, query) ?? refuse("This source has no time field.");
	if (buckets.some((b) => b.member !== dimension)) refuse(`A time step is on "${dimension}".`);
	const tile =
		own === undefined
			? undefined
			: resolveRange(own.range, requestInstant(clock.now, clock.quantumSeconds), clock.calendar);
	const windows = buckets.map((b) => windowSpan(b, clock.calendar));
	const spans = tile === undefined ? windows : [tile, ...windows];
	const from = spans.map((s) => s.from).reduce((a, b) => latest(a, b));
	const to = latest(
		from,
		spans.map((s) => s.to).reduce((a, b) => earliest(a, b)),
	);
	return { dimension, range: { from: formatTextTime(from), to: formatTextTime(to) } };
}

/** A grain that draws a range in a readable number of points. */
function fitGrain(days: number, dateOnly: boolean): Grain {
	if (days <= 1 / 24 && !dateOnly) return "minute";
	if (days <= 2 && !dateOnly) return "hour";
	if (days <= 62) return "day";
	if (days <= 210) return "week";
	return days <= 1100 ? "month" : "quarter";
}

/** The rows behind a drill over time: its range (the last 12 months when the tile has none), by a grain. */
export function trendQuery(
	model: Model,
	set: WireQuery,
	clock: DrillClock,
	grain?: Grain,
): WireQuery {
	const dimension =
		trendDimension(model, set) ?? refuse("This source has no time field to draw over time.");
	const range = set.time?.range ?? { last: 12, unit: "month" as const, includeCurrent: true };
	const span = resolveRange(range, requestInstant(clock.now, clock.quantumSeconds), clock.calendar);
	const days = span === undefined ? 0 : Number(span.to - span.from) / Number(MICROS_PER_DAY);
	const def = resolveDimension(model, set.source, dimension)?.dimension;
	const dateOnly = def?.kind === "time" && def.storage === "date";
	return {
		...set,
		time: { dimension, range, grain: grain ?? fitGrain(days, dateOnly) },
		fill: "zero",
	};
}
