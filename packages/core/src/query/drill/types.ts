import type { Primitive } from "../../types/primitives";
import type { Calendar, Cell, Grain, Picks, ResolvedRange, WireQuery } from "../types";

/**
 * One step into the rows behind a mark, as the server reads it from the answer it drew:
 *
 * - `group`: a bar, a slice, a table row or a cell, one value per field it is grouped by (a
 *   segment carries both). A null value is the group of rows where the field is not set.
 * - `bucket`: a time point, its exact window `[from, to)` from the engine's own calendar.
 * - `other`: the rows a limit left out: those in none of the groups it kept, each group its
 *   values of `members`.
 *
 * A step never travels as itself: it is sealed into a selection, so a client cannot write one.
 */
export type DrillStep =
	| { group: readonly { member: string; value: Primitive }[] }
	| { bucket: { member: string; from: string; to: string } }
	| { other: { members: readonly string[]; kept: readonly (readonly Primitive[])[] } };

/**
 * What a selection holds, sealed by the server: the steps one mark adds (none for a total or a
 * single number), and the mark's value of each line when it was drawn, by its column id.
 */
export type Selection = {
	steps: readonly DrillStep[];
	clicked?: Readonly<Record<string, Cell>>;
	/** A mark of the comparison period: its rows are read in that period's window. */
	previous?: true;
};

/**
 * What an execution holds, sealed by the server: the range the tile resolved to, its calendar
 * and the document's version, so a drill opened at 23:59 still reads the same day at midnight.
 */
export type PinnedExecution = {
	range?: ResolvedRange;
	/** The comparison period's range, for a mark of the period before. */
	compare?: ResolvedRange;
	calendar: Calendar;
	version?: number;
};

/** A path into a tile, opened: its steps, and which of its lines was clicked (`m1`, `c1`). */
export type Drill = { steps: readonly DrillStep[]; measure?: string };

/** Where a drill starts: a dashboard's tile, by reference, or a free query. */
export type DrillOrigin =
	| {
			kind: "dashboard";
			dashboardId: string;
			widgetId: string;
			/** One of the widget's queries; `main` when not given. */
			query?: string;
			picks: Picks;
			/** An earlier version, or the viewer's draft; the published head when not given. */
			document?: { version: number } | { draft: true };
	  }
	| { kind: "query"; query: WireQuery };

/** What a drill shows. */
export type DrillView =
	| { by: "breakdown"; member?: string; search?: string }
	| { by: "trend"; grain?: Grain }
	/** `numerator`: a ratio's Items, only the rows its numerator counts. */
	| { by: "items"; numerator?: true }
	| { by: "explanation" };

/**
 * A drill as plain data: where it starts, which line was clicked (`entry`, a column id such as
 * `m1`; needed when the tile has more than one), the pinned execution and the path, both sealed
 * by the server, and the view open. It lives in a dashboard's view state, so Share and Back keep
 * it, and it is all a page of the host's own needs to open the drill.
 */
export type DrillState = {
	origin: DrillOrigin;
	entry?: string;
	execution: string;
	/** Sealed selections, root first; at most `MAX_DRILL_STEPS`. */
	path: readonly string[];
	view: DrillView;
	/** The view each earlier step had, so a breadcrumb opens it as it was. */
	views?: readonly DrillView[];
};

/** A path is at most this many selections; a deeper one is refused. */
export const MAX_DRILL_STEPS = 8;

/** Other is drillable only when its limit kept at most this many groups. */
export const MAX_KEPT_GROUPS = 50;

/** A field a drill can be broken down by, as a viewer reads it. */
export type DrillField = { id: string; label: string };

/** What the rows behind a line are, and so what its Items list. */
export type DrillSemantics = "rows" | "non-null" | "distinct" | "ratio" | "expression";

/** Whether a drill can show a view, and why not when it cannot. */
export type DrillCan = { ok: true } | { ok: false; reason: string };
