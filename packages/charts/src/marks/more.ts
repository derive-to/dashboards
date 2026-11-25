import { keyOf, type Named } from "../data/rows";
import type { Env, Unseen } from "../data/types";
import { type AllWords, wordsOf } from "../data/words";
import type { HoverColumn, SceneNode, UnseenRow } from "../scene/types";
import { isolated } from "../text/bidi";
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
 * The words that name what was left out in a width: as many by name as fit there, the rest
 * counted; the first alone, cut, when even that does not fit. Each name is set apart from the
 * words and the count beside it (`isolated`), so a name read right to left cannot pull the
 * count into its own order, and only the names a line is tried with are set apart. That is the
 * most names whose line fits, found by doubling from one name and then halving, rather than by
 * trying every count: a chart of thousands of rows measures a few dozen short lines, not
 * thousands of long ones. The line of every name is tried first only when it could fit: when
 * even the ", " or ". " between each two is no wider than the width.
 *
 * The search assumes a line grows as it names more, and it nearly does. Naming them all drops
 * the count, so that line is tried first on its own. And naming one more can make a line
 * narrower by one step: an empty name adds only ", ", narrower than the digit the count loses
 * going from ten to nine. The step after it adds a whole ", " again, so a count that does not
 * fit rules out every count two or more past it; the two counts past the one the search
 * settles on are tried too, and the answer is the one counting down from every name would
 * give. A law holds it to that for the built-in words, and for a host's own (`notShown`) of
 * the same shape: names parted by more than a digit is wide (so by more than ", " too), then
 * the count, written the same way whatever its number. Words that part names by nothing, or
 * whose count changes its form with its number (", another" for one, ", 14 more not included"
 * for more), can get narrower as they name more: there the line may name fewer than counting
 * down would, and still fits.
 */
function leftText(
	left: readonly HoverColumn[],
	at: { width: number; env: Env; says?: Says },
): string {
	const notShown = at.says ?? wordsOf(at.env).notShown;
	const all = left.length;
	// The names set apart so far, in order: a line of a few names sets apart only those.
	const labels: string[] = [];
	const said = (named: number) => {
		for (const thing of left.slice(labels.length, named)) labels.push(isolated(thing.label));
		return notShown(labels.slice(0, named), all - named);
	};
	const fits = (named: number) => at.env.measure(said(named), TEXT.tick) <= at.width;
	// Names are parted by ", ", and the groups of a line of reasons by ". ".
	const parted = Math.min(at.env.measure(", ", TEXT.tick), at.env.measure(". ", TEXT.tick));
	const could = !(parted > 0) || (all - 1) * parted <= at.width;
	if (all <= 1 || (could && fits(all))) return said(all);
	return said(mostThatFit(fits, all - 1));
}

/**
 * The most of `most` names that `fits` allows, at least one. It doubles from one name until a
 * count does not fit, so the lines measured are about as long as the answer however many names
 * there are; halves between the last that fit and the one that did not; then tries the two
 * counts past where it settles.
 */
function mostThatFit(fits: (named: number) => boolean, most: number): number {
	let low = 1;
	while (low * 2 <= most && fits(low * 2)) low *= 2;
	// The first doubling that did not fit rules itself out; past `most` there is nothing to name.
	let high = Math.min(most, low * 2 - 1);
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (fits(middle)) low = middle;
		else high = middle - 1;
	}
	const past = [low + 2, low + 1].filter((named) => named <= most);
	return past.find((named) => fits(named)) ?? low;
}

/** How a line names what it leaves out: the first few by name, the rest counted. */
export type Says = (named: readonly string[], more: number) => string;

/**
 * The line that names what was left out, its middle at `y`; nothing when everything is drawn.
 * It says "Not shown" (`Words.notShown`) unless it is given the words to say it in (`says`): a
 * chart of a whole names the parts it cannot draw as not drawn.
 */
export function leftLine(
	left: readonly HoverColumn[],
	at: { x?: number; y: number; width: number; env: Env; says?: Says },
): SceneNode[] {
	return left.length === 0 ? [] : [line(leftText(left, at), at)];
}

/** Some things left out for one reason, and the words that name them for it: "Not drawn: A, B". */
type Group = { left: readonly HoverColumn[]; says: Says };

/**
 * The things of some groups in the order a line gives them room: each group's first, then each
 * group's second, and so on, so every reason is seen by a name before any has two. Each with the
 * place of its group.
 */
function inTurn(groups: readonly Group[]): { group: number; thing: HoverColumn }[] {
	const most = groups.reduce((top, group) => Math.max(top, group.left.length), 0);
	return Array.from({ length: most }, (_v, turn) =>
		groups.flatMap((group, at) => {
			const thing = group.left[turn];
			return thing === undefined ? [] : [{ group: at, thing }];
		}),
	).flat();
}

/**
 * The line that names what was left out for some reasons, a group a reason in its own words,
 * each group a sentence: "No value, not in the shares: Phone. Below zero: Refunds". (A dot
 * would part a stack's row from its part in a name: "Growth · Phone".) As many names as fit,
 * given room in turn, each group's first before any group's second; each group counts the rest
 * of its own. A group with nothing in it says nothing; nothing at all when no group has anything.
 */
function groupsLine(
	groups: readonly Group[],
	at: { x?: number; y: number; width: number; env: Env },
): SceneNode[] {
	const some = groups.filter((group) => group.left.length > 0);
	const order = inTurn(some);
	const says: Says = (named) =>
		some
			.map((group, place) => {
				const own = named.filter((_name, i) => order[i]?.group === place);
				return group.says(own, group.left.length - own.length);
			})
			.join(". ");
	return leftLine(
		order.map((one) => one.thing),
		{ ...at, says },
	);
}

/** The reasons a thing is not drawn, in the order a line names them: those with no value first. */
const WHYS: readonly Unseen[] = ["none", "below", "zero", "small", "paths", "past"];

/**
 * The words a line names things not drawn for one reason in, the same in every kind. Where the
 * chart writes shares on the plot (`shared`), a missing value says it is left out of them: one
 * might take it for zero, which is in them. A value below zero has no length in a whole, so
 * that it is not in them goes without saying on the line; the summary and a pointer say it.
 */
function whyWords(why: Unseen, at: { shared: boolean; words: AllWords }): Says {
	const { words } = at;
	if (why === "none") return at.shared ? words.notInShares : words.noValues;
	return {
		below: words.belowZeros,
		zero: words.zeros,
		small: words.tooSmalls,
		paths: words.noPaths,
		past: words.notShown,
	}[why];
}

/** A thing not drawn, by key and name, and why. */
export type UnseenThing = HoverColumn & { why: Unseen };

/**
 * The line under a plot that names what a chart did not draw, a group a reason, each in its own
 * words ("No value: Phone. Below zero: Refunds. Zero: Fees"), in the order of `WHYS`; nothing
 * when everything is drawn. Every kind names what it did not draw by this, so the same reason
 * reads alike in every kind.
 */
export function unseenLine(
	things: readonly UnseenThing[],
	at: { x?: number; y: number; width: number; env: Env; shared: boolean },
): SceneNode[] {
	const words = wordsOf(at.env);
	const groups = WHYS.map((why) => ({
		left: things.filter((thing) => thing.why === why),
		says: whyWords(why, { shared: at.shared, words }),
	}));
	return groupsLine(groups, at);
}

/** A scene's list of what it left out: none when it drew everything. */
export const leftOf = (left: readonly HoverColumn[]) => (left.length === 0 ? {} : { left });

/** A hover's rows of the table that no mark stands for: none when every thing given has a mark. */
export const unseenOf = (unseen: readonly UnseenRow[]) => (unseen.length === 0 ? {} : { unseen });
