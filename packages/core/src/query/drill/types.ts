import type { Primitive } from "../../types/primitives";
import type { Grain, Picks } from "../types";

/**
 * One step into the rows behind a mark. A step names values, never a filter: the server turns
 * them back into filters it checks against the tile, so a drill can only narrow.
 *
 * - `group`: a bar, a slice, a table row or a cell, one value per field it is grouped by (a
 *   segment carries both). A null value is the group of rows where the field is not set.
 * - `bucket`: a time point, the half-open window `[from, to)`. Each end is a date (its first
 *   instant in the dashboard's zone) or a time with its offset.
 * - `other`: the rows a limit left out: those in none of the groups it kept, each group its
 *   values of `members`. The kept groups travel with the step, so a shared link opens the same
 *   rows however the data has moved since; a list of groups to leave out can only narrow.
 */
export type DrillStep =
	| { group: readonly { member: string; value: Primitive }[] }
	| { bucket: { member: string; from: string; to: string } }
	| { other: { members: readonly string[]; kept: readonly (readonly Primitive[])[] } };

/**
 * A path into a tile: its steps, and which of its lines was clicked (`m1`, `c1`). A tile of
 * one line needs no `measure`; one of more names the line.
 */
export type Drill = { steps: readonly DrillStep[]; measure?: string };

/** What a drill shows: its breakdown by another field, its trend over time, or its items. */
export type DrillView =
	| { by: "breakdown"; member?: string }
	| { by: "trend"; grain?: Grain }
	| { by: "items"; after?: string; limit?: number };

/** The view a drill has open, as a link keeps it. `table`: items as a table of every column. */
export type DrillOpen =
	| { by: "breakdown"; member?: string }
	| { by: "trend"; grain?: Grain }
	| { by: "items"; table?: true };

/** A drill as a dashboard's view carries it in a link: the tile, the path and the view open. */
export type DrillState = Drill & {
	widgetId: string;
	/** One of the widget's queries; `main` when not given. */
	query?: string;
	view?: DrillOpen;
};

/**
 * A drill that stands alone, for a page or a drawer of the host's own: everything it needs to
 * ask the server, with no dashboard around it.
 */
export type DrillTarget = DrillState & {
	dashboardId: string;
	picks: Picks;
	version?: number;
	draft?: true;
};

/** A path is at most this many steps; a deeper one is refused. */
export const MAX_DRILL_STEPS = 8;

/** A field a drill can be broken down by, as a viewer reads it. */
export type DrillField = { id: string; label: string };

/**
 * Why a drill lists no items: a distinct count counts entities, not rows, and a formula is
 * computed; neither has rows of its own to list.
 */
export type ItemsOff = "distinct" | "formula";
