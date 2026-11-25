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
// a host and the laws all read. That line is written whole: a count of the rest only ever
// follows a name, and where not even one name a reason fits, it takes a second line when the
// chart gives it one, else it says one count that fits ("5 not drawn"), every name still in the
// summary and the reader's table. A legend that has no room to name every series counts them:
// their marks are drawn, only their names are not.

/**
 * The room under a plot for the line that names or counts what was left out: its line, and a
 * gap of its own that keeps it apart from the time under the plot.
 */
export const MORE_ROOM = LINE.tick + 6;

/** Where a line of grey words goes: its middle at `y`, from `x`, in a width. */
type At = { x?: number; y: number; width: number; env: Env };

/** One line of grey words, its middle at `y`, cut to the width. */
const line = (text: string, at: At): SceneNode => ({
	kind: "text",
	part: "more",
	x: at.x ?? 0,
	y: at.y,
	...fitted(text, at.width, TEXT.tick, at.env.measure),
	...TEXT.tick,
	baseline: "middle",
});

/** Whether a line of grey words fits a width whole. */
const fits = (text: string, at: Pick<At, "width" | "env">) =>
	at.env.measure(text, TEXT.tick) <= at.width;

/** One line of grey words, whole, its middle at `y`: nothing when it does not fit. */
const wholeLine = (text: string, at: At): SceneNode[] => (fits(text, at) ? [line(text, at)] : []);

/** The line that says how many things there was no room for, its middle at `y`; nothing for none. */
export function moreLine(left: number, at: At): SceneNode[] {
	return left <= 0 ? [] : [line(wordsOf(at.env).more(left), at)];
}

/** One count of everything a line would have named, when not one name a reason fits ("5 not drawn"); nothing when even that does not. */
const countLine = (count: number, at: At): SceneNode[] =>
	wholeLine(wordsOf(at.env).notDrawn(count), at);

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
	at: { width: number; env: Env; says?: Says; least?: number },
): string | undefined {
	const notShown = at.says ?? wordsOf(at.env).notShown;
	const all = left.length;
	const least = Math.min(all, at.least ?? 1);
	// The names set apart so far, in order: a line of a few names sets apart only those.
	const labels: string[] = [];
	const said = (named: number) => {
		for (const thing of left.slice(labels.length, named)) labels.push(isolated(thing.label));
		return notShown(labels.slice(0, named), all - named);
	};
	const fit = (named: number) => fits(said(named), at);
	// Names are parted by ", ", and the groups of a line of reasons by ". ".
	const parted = Math.min(at.env.measure(", ", TEXT.tick), at.env.measure(". ", TEXT.tick));
	const could = !(parted > 0) || (all - 1) * parted <= at.width;
	if (least >= all || (could && fit(all))) return fit(all) ? said(all) : undefined;
	// The least may not fit where one more does: an empty name is narrower than a digit.
	const named = mostThatFit(fit, { least, most: all - 1 });
	return fit(named) ? said(named) : undefined;
}

/**
 * The most names that `fits` allows, from `least` to `most`; `least` when none does. It doubles from the
 * least until a count does not fit, so the lines measured are about as long as the answer
 * however many names there are; halves between the last that fit and the one that did not;
 * then tries the two counts past where it settles.
 */
function mostThatFit(fit: (named: number) => boolean, at: { least: number; most: number }): number {
	const { most } = at;
	let low = at.least;
	while (low * 2 <= most && fit(low * 2)) low *= 2;
	// The first doubling that did not fit rules itself out; past `most` there is nothing to name.
	let high = Math.min(most, low * 2 - 1);
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (fit(middle)) low = middle;
		else high = middle - 1;
	}
	const past = [low + 2, low + 1].filter((named) => named <= most);
	return past.find((named) => fit(named)) ?? low;
}

/** How a line names what it leaves out: the first few by name, the rest counted. */
export type Says = (named: readonly string[], more: number) => string;

/**
 * The line that names what was left out, its middle at `y`; nothing when everything is drawn.
 * It says "Not shown" (`Words.notShown`) unless it is given the words to say it in (`says`): a
 * chart of a whole names the parts it cannot draw as not drawn. Whole, with one name at least;
 * else one count that fits ("14 not drawn"); in a width too narrow even for that, the first
 * name alone, cut, so a chart of rows always says where it cut them.
 */
export function leftLine(left: readonly HoverColumn[], at: At & { says?: Says }): SceneNode[] {
	const [first] = left;
	if (first === undefined) return [];
	const text = leftText(left, at);
	if (text !== undefined) return [line(text, at)];
	const count = countLine(left.length, at);
	if (count.length > 0) return count;
	const notShown = at.says ?? wordsOf(at.env).notShown;
	return [line(notShown([isolated(first.label)], left.length - 1), at)];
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
 * The words that name what was left out for some reasons, a group a reason in its own words,
 * each group a sentence: "No value, not in the shares: Phone. Below zero: Refunds". (A dot
 * would part a stack's row from its part in a name: "Growth · Phone".) As many names as fit,
 * given room in turn, each group's first before any group's second, so every group names one at
 * least; each group counts the rest of its own. None when not even that fits whole.
 */
function groupsText(groups: readonly Group[], at: Pick<At, "width" | "env">): string | undefined {
	const order = inTurn(groups);
	const says: Says = (named) =>
		groups
			.map((group, place) => {
				const own = named.filter((_name, i) => order[i]?.group === place);
				return group.says(own, group.left.length - own.length);
			})
			.join(". ");
	return leftText(
		order.map((one) => one.thing),
		{ ...at, says, least: groups.length },
	);
}

/**
 * The groups on two lines, the first holding as many as name one each there: none when no way
 * of parting them names one each on both.
 */
function twoLines(
	groups: readonly Group[],
	at: Pick<At, "width" | "env">,
): readonly [string, string] | undefined {
	let found: readonly [string, string] | undefined;
	for (let first = groups.length - 1; first > 0 && found === undefined; first--) {
		const top = groupsText(groups.slice(0, first), at);
		const under = top === undefined ? undefined : groupsText(groups.slice(first), at);
		if (top !== undefined && under !== undefined) found = [top, under];
	}
	return found;
}

/**
 * The line that names what was left out for some reasons (`groupsText`), its last line's middle
 * at `y`. Where one name a reason does not fit on one line, it takes two when it may (`lines`),
 * the first a line over `y`; else one count of them all that fits. Nothing when no group has
 * anything.
 */
function groupsLine(groups: readonly Group[], at: At & { lines: number }): SceneNode[] {
	const some = groups.filter((group) => group.left.length > 0);
	if (some.length === 0) return [];
	const one = groupsText(some, at);
	if (one !== undefined) return [line(one, at)];
	const two = at.lines > 1 ? twoLines(some, at) : undefined;
	if (two !== undefined) return [line(two[0], { ...at, y: at.y - LINE.tick }), line(two[1], at)];
	return countLine(
		some.reduce((all, group) => all + group.left.length, 0),
		at,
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

/** The things not drawn in their groups, a reason each, in the order of `WHYS`, each in its own words. */
function groupsOf(things: readonly UnseenThing[], at: { env: Env; shared: boolean }): Group[] {
	const words = wordsOf(at.env);
	return WHYS.map((why) => ({
		left: things.filter((thing) => thing.why === why),
		says: whyWords(why, { shared: at.shared, words }),
	}));
}

/**
 * The line under a plot that names what a chart did not draw, a group a reason, each in its own
 * words ("No value: Phone. Below zero: Refunds. Zero: Fees"), in the order of `WHYS`; nothing
 * when everything is drawn. Every kind names what it did not draw by this, so the same reason
 * reads alike in every kind. Its last line's middle is at `y`; given room for two (`lines`), it
 * takes a second over it where one name a reason does not fit on one (`unseenLines`).
 */
export function unseenLine(
	things: readonly UnseenThing[],
	at: At & { shared: boolean; lines?: number },
): SceneNode[] {
	return groupsLine(groupsOf(things, at), { ...at, lines: at.lines ?? 1 });
}

/**
 * How many lines the line naming what a chart did not draw takes in a width: two where one name
 * a reason fits on two lines and not on one, else one (a count, when one name a reason fits
 * nowhere), none for nothing. A chart that has the room gives it a second line under its plot.
 */
export function unseenLines(
	things: readonly UnseenThing[],
	at: Pick<At, "width" | "env"> & { shared: boolean },
): number {
	const some = groupsOf(things, at).filter((group) => group.left.length > 0);
	if (some.length === 0) return 0;
	return groupsText(some, at) === undefined && twoLines(some, at) !== undefined ? 2 : 1;
}

/** A scene's list of what it left out: none when it drew everything. */
export const leftOf = (left: readonly HoverColumn[]) => (left.length === 0 ? {} : { left });

/** A hover's rows of the table that no mark stands for: none when every thing given has a mark. */
export const unseenOf = (unseen: readonly UnseenRow[]) => (unseen.length === 0 ? {} : { unseen });
