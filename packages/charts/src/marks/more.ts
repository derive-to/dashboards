import { keyOf, type Named } from "../data/rows";
import type { Env } from "../data/types";
import { wordsOf } from "../data/words";
import type { HoverColumn, SceneNode } from "../scene/types";
import { fitted } from "../text/measure";
import { TEXT } from "../theme";

// When a chart has no room for everything it was given, it says so: one small grey line where
// the next row, panel or legend entry would have gone. A chart that leaves things out (rows,
// panels) names them there, as many by name as fit and the rest counted, and lists them in its
// scene (`Scene.left`): the one description of what it did not draw, which the picture's line,
// a host and the laws all read. A legend that has no room to name every series counts them:
// their marks are drawn, only their names are not.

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
 * The words that name what was left out in a width: as many by name as fit there, the rest
 * counted; the first alone, cut, when even that does not fit. That is the most names whose
 * line fits, found by halving rather than by trying every count, so a chart of thousands of
 * rows measures its line a few dozen times, not thousands.
 *
 * Halving assumes a line grows as it names more, and it nearly does. Naming them all drops the
 * count, so that line is tried first on its own. And naming one more can make a line narrower
 * by one step: an empty name adds only ", ", narrower than the digit the count loses going from
 * ten to nine. The step after it adds a whole ", " again, so a count that does not fit rules
 * out every count two or more past it; the two counts past the one halving settles on are
 * tried too, and the answer is the one counting down from every name would give.
 */
function leftText(left: readonly HoverColumn[], at: { width: number; env: Env }): string {
	const labels = left.map((thing) => thing.label);
	const notShown = wordsOf(at.env).notShown;
	const said = (named: number) => notShown(labels.slice(0, named), labels.length - named);
	const fits = (named: number) => at.env.measure(said(named), TEXT.tick) <= at.width;
	const all = labels.length;
	if (all <= 1 || fits(all)) return said(all);
	return said(mostThatFit(fits, all - 1));
}

/** The most of `most` names that `fits` allows, at least one: halved, then the two past it tried. */
function mostThatFit(fits: (named: number) => boolean, most: number): number {
	let low = 1;
	let high = most;
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (fits(middle)) low = middle;
		else high = middle - 1;
	}
	const past = [low + 2, low + 1].filter((named) => named <= most);
	return past.find((named) => fits(named)) ?? low;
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
