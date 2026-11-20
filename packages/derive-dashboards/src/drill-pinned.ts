import type { PinnedExecution } from "@derive-to/dashboards-core";
import type { Execution } from "./execute";

/** Whether a query's range is relative to now ("last 30 days"). */
const isRelative = (time: Execution["query"]["time"]) => time !== undefined && "last" in time.range;

/**
 * The execution as the answer was drawn: its pinned range and calendar, so the drill does not
 * move; for a mark of the period before, that period's range. It reads the drill's model: the
 * source's own fields and a drill's (`drillModel`).
 */
export function pinnedTo(x: Execution, at: PinnedExecution, previous: boolean): Execution {
	const options = { ...x.rt.options, model: x.rt.drillModel };
	// A drill reads live, never from the answer cache: Refresh means now, and a cached total beside
	// live rows would not add up.
	const pinned = { ...x, rt: { ...x.rt, options, cache: undefined }, calendar: at.calendar };
	const time = x.query.time;
	// A relative range read again at the instant the tile was drawn gives its span, and its
	// period before steps back as the tile's did (by calendar units, across a DST change too).
	if (!previous && at.now !== undefined && isRelative(time))
		return { ...pinned, now: new Date(at.now) };
	const range = previous ? at.compare : at.range;
	if (time === undefined || range === undefined) return pinned;
	return {
		...pinned,
		query: {
			...x.query,
			time: {
				dimension: time.dimension,
				range,
				...(time.grain === undefined ? {} : { grain: time.grain }),
				...(previous || time.compare === undefined ? {} : { compare: time.compare }),
			},
		},
	};
}
