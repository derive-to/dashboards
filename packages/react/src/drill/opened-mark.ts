import type { DrillState } from "@derive-to/dashboards-core";
import type { OpenedMark } from "./props";

// Which mark of a tile a drill was opened from. A drill's state names its steps, not the mark
// that was clicked, so the mark is remembered beside the drill it opened, and is that drill's
// alone: a drill reached another way (Back to another row's, a link) has none, rather than the
// last one clicked.

/** A tile's mark, as its tile is told of it. Made once a click, so it is the same thing while it holds. */
export type TileMark = { widgetId: string; mark: OpenedMark };

/**
 * A mark a click opened a drill from, with the first steps that drill has been written with:
 * as the click wrote it, then as the server sealed it.
 */
export type Opened = { at: TileMark; firsts: readonly string[] };

/** How many drills' marks are kept: enough for Back through the marks a reader tried in one tile. */
const KEPT = 12;

/** A drill's first step as written, which says which mark it is of; "" for the whole tile's. */
const firstOf = (state: DrillState) => state.path[0] ?? "";

const widgetOf = (state: DrillState) =>
	state.origin.kind === "dashboard" ? state.origin.widgetId : undefined;

/** Whether a drill is one this mark opened. */
const opens = (opened: Opened, state: DrillState) =>
	opened.at.widgetId === widgetOf(state) && opened.firsts.includes(firstOf(state));

/** The marks kept, with the one a click just opened a drill from; a drill opened from no mark adds none. */
export function withOpened(
	kept: readonly Opened[],
	state: DrillState,
	mark?: OpenedMark,
): readonly Opened[] {
	const widgetId = widgetOf(state);
	if (mark === undefined || widgetId === undefined) return kept;
	const others = kept.filter((one) => !opens(one, state));
	return [...others, { at: { widgetId, mark }, firsts: [firstOf(state)] }].slice(-KEPT);
}

/**
 * The marks kept, after the panel moved its drill from one state to another (the server sealed
 * a click, a step deeper, a step back): the drill is of the same mark, however its first step
 * is now written. A move to the whole tile (no step left) is of no mark.
 */
export function followed(
	kept: readonly Opened[],
	from: DrillState,
	to: DrillState,
): readonly Opened[] {
	const first = firstOf(to);
	if (to.path.length === 0 || !kept.some((one) => opens(one, from) && !opens(one, to))) return kept;
	return kept.map((one) =>
		opens(one, from) && !opens(one, to) ? { ...one, firsts: [...one.firsts, first] } : one,
	);
}

/** The mark the drill shown was opened from; none for a drill no click here opened. */
export function markOf(kept: readonly Opened[], drill?: DrillState): TileMark | undefined {
	if (drill === undefined) return undefined;
	return kept.findLast((one) => opens(one, drill))?.at;
}
