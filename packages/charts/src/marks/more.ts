import { keyOf, type Named } from "../data/rows";
import type { Env } from "../data/types";
import { wordsOf } from "../data/words";
import type { HoverColumn, SceneNode } from "../scene/types";
import { fitted } from "../text/measure";
import { LINE, TEXT } from "../theme";

// When a chart has no room for everything it was given, it says so: one small grey line where
// the next row, panel or legend entry would have gone. A chart that leaves things out (rows,
// panels) names them there, as many by name as fit and the rest counted, and lists them in its
// scene (`Scene.left`): the one description of what it did not draw, which the picture's line,
// a host and the laws all read. A legend that has no room to name every series counts them:
// their marks are drawn, only their names are not.

/**
 * The room under a plot for the line that names or counts what was left out: its line, and a
 * gap of its own that keeps it apart from the time under the plot.
 */
export const MORE_ROOM = LINE.tick + 6;

/** One line of grey words, its middle at `y`, cut to the width. */
const line = (text: string, at: { x?: number; y: number; width: number; env: Env }): SceneNode => ({
	kind: "text",
	part: "more",
	x: at.x ?? 0,
	y: at.y,
	...fitted(text, at.width, TEXT.tick, at.env.measure),
	...TEXT.tick,
	baseline: "middle",
});

/** The line that says how many things there was no room for, its middle at `y`; nothing for none. */
export function moreLine(
	left: number,
	at: { x?: number; y: number; width: number; env: Env },
): SceneNode[] {
	return left <= 0 ? [] : [line(wordsOf(at.env).more(left), at)];
}

/** What some given things leave out when only some are drawn: each one not drawn, by key and name, in the given order. */
export function leftOut(all: readonly Named[], drawn: readonly Named[]): HoverColumn[] {
	const kept = new Set(drawn);
	return all.flatMap((thing) =>
		kept.has(thing) ? [] : [{ key: keyOf(thing), label: thing.label }],
	);
}

/**
 * The words that name what was left out in a width: every one when all fit, else as many by
 * name as fit there and the rest counted; the first alone, cut, when even that does not fit.
 * Counted from the first up, so naming what fits costs what fits, not all that was left out.
 */
function leftText(left: readonly HoverColumn[], at: { width: number; env: Env }): string {
	const said = (named: number) =>
		wordsOf(at.env).notShown(
			left.slice(0, named).map((thing) => thing.label),
			left.length - named,
		);
	const fits = (named: number) => at.env.measure(said(named), TEXT.tick) <= at.width;
	if (fits(left.length)) return said(left.length);
	let named = 1;
	while (named + 1 < left.length && fits(named + 1)) named += 1;
	return said(named);
}

/** The line that names what was left out, its middle at `y`; nothing when everything is drawn. */
export function leftLine(
	left: readonly HoverColumn[],
	at: { x?: number; y: number; width: number; env: Env },
): SceneNode[] {
	return left.length === 0 ? [] : [line(leftText(left, at), at)];
}

/** A scene's list of what it left out: none when it drew everything. */
export const leftOf = (left: readonly HoverColumn[]) => (left.length === 0 ? {} : { left });
