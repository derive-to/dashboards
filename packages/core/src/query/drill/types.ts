import type { DrillReason } from "../../error/codes";
import type { Primitive } from "../../types/primitives";
import type { Calendar, Cell, Grain, Picks, ResolvedRange, WireQuery } from "../types";

/**
 * One step into the rows behind a mark, as the server reads it from the answer it drew:
 *
 * - `group`: a bar, a slice, a table row or a cell, one value per field it is grouped by (a
 *   segment carries both). A null value is the group of rows where the field is not set.
 * - `bucket`: a time point, its exact window `[from, to)` from the engine's own calendar.
 * - `other`: the rows a limit left out: those in none of the groups it kept, each group its
 *   values of `members`. The kept set is the engine's own, complete, never read off the rows.
 * - `search`: the rows whose field contains a text, as a searched Breakdown read them; it
 *   travels with an Other drawn under the search, so that Other stays the searched one.
 *
 * A step never travels as itself: it is sealed into a selection, so a client cannot write one.
 */
export type DrillStep =
	| { group: readonly { member: string; value: Primitive }[] }
	| { bucket: { member: string; from: string; to: string; grain?: Grain } }
	| { other: { members: readonly string[]; kept: readonly (readonly Primitive[])[] } }
	| { search: { member: string; text: string } };

/**
 * What a selection holds, sealed by the server: the steps one mark adds (none for a total or a
 * single number), and the mark's value of each line when it was drawn, by its column id.
 */
export type Selection = {
	steps: readonly DrillStep[];
	clicked?: Readonly<Record<string, Cell>>;
	/** A mark of the comparison period: its rows are read in that period's window. */
	previous?: true;
	/** The execution it was drawn under (`PinnedExecution.id`): a selection opens only under it. */
	exec?: string;
	/** The steps it was drawn under, as a digest: a selection opens only after those same steps. */
	parent?: string;
};

/**
 * What an execution holds, sealed by the server: the range the tile resolved to, its calendar
 * and the document's version, so a drill opened at 23:59 still reads the same day at midnight.
 */
export type PinnedExecution = {
	/** Names this execution, so a selection drawn under another one is refused. */
	id: string;
	/** Who drew it: the fingerprint of the issuing viewer's access, never readable. */
	by: string;
	/** A draft's content as drawn, so a draft that changed since is stale. */
	revision?: string;
	/** The host's context it was drawn under (its key), so a drill under another one is stale. */
	context?: string;
	range?: ResolvedRange;
	/**
	 * The instant the answer was drawn at: a relative range ("last 30 days") is read again at
	 * it, so the drill reads the same span and the same period before as the tile.
	 */
	now?: string;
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

/** The field a reader sorts a list by, one of its columns, and which way. */
export type ChosenOrder = { member: string; dir: "asc" | "desc" };

/** What a drill shows. */
export type DrillView =
	| { by: "breakdown"; member?: string; search?: string }
	| { by: "comparison"; member: string; thenBy?: string }
	| { by: "trend"; grain?: Grain }
	/**
	 * `numerator`: a ratio's Items, only the rows its numerator counts. `search` and `order` are
	 * of the whole list, read by whoever serves the rows, where the answer's `can` offers them.
	 */
	| { by: "items"; numerator?: true; fields?: true; search?: string; order?: ChosenOrder }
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

/**
 * What the limits of an answer kept, as the engine ranked them: each dimension with a limit of
 * its own, by its index, with every value it kept (whether or not a row shows it). A drill's
 * Other is the rows in none of them, so it is read from here, never from the rows drawn.
 */
export type Cuts = { segments: readonly (readonly [number, readonly Cell[]])[] };

/** A path is at most this many selections; a deeper one is refused. */
export const MAX_DRILL_STEPS = 8;

/**
 * Maximum number of rows a sealed answer can open, counted from the start of the answer: every
 * minute of a day the clocks go back on.
 */
export const MAX_DRILL_ROWS = 1500;

/** Other is drillable only when its limit kept at most this many groups. */
export const MAX_KEPT_GROUPS = 50;

/** The groups a Breakdown draws at first. It reads `MAX_KEPT_GROUPS`, and a button draws the rest. */
export const BREAKDOWN_FIRST = 10;

/** A field a drill can be broken down by, as a viewer reads it. */
export type DrillField = { id: string; label: string; single?: true };

/** What the rows behind a line are, and so what its Items list. */
export type DrillSemantics = "rows" | "non-null" | "distinct" | "ratio" | "expression";

/** Whether a drill can show a view, and why not when it cannot: a code, and its English text. */
export type DrillCan = { ok: true } | { ok: false; code: DrillReason; reason: string };
