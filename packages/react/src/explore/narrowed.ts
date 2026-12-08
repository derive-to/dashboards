import type { QueryAnswer, ResolvedRange } from "@derive-to/dashboards-core";
import type { BuilderState } from "../builder/base";
import { type Condition, treeOf } from "../builder/filter-tree";
import { fieldIn, type Meta } from "../builder/labels";

// The quiet line under Explore's title: what the answer is narrowed to and the dates it covers,
// "Priority is high · Sep 8 to Dec 6". It says the facts a reader of the chart needs that the
// title leaves out. A condition is written whole, as its pick in the sentence writes it: a value
// alone ("high") does not say what it is a value of. One on a field the viewer's listing does not
// hold is left out: it has no name to show, and the sentence says it is kept.

/** How the line writes a condition and a span: the sentence's own words, a tile's span line. */
export type NarrowedWords = {
	/** A condition as its pick in the sentence writes it: "Priority is high". */
	condition: (c: Condition) => string;
	/** The dates an answer covers, as a tile's own span line writes them. */
	period: (range: ResolvedRange, timeZone: string) => string;
	/** Between two facts: " · ". */
	between: string;
};

/** The most conditions the line names. */
const MOST = 2;

/** Whether a condition keeps one value ("is") of a field the listing holds. */
function namesOne(meta: Meta, c: Condition): boolean {
	const is = (c.op === "in" || c.op === "equals") && c.values.length === 1;
	return is && fieldIn(meta, c.member) !== undefined;
}

/** Each top condition that keeps one value ("is"), where every row must pass it. */
function oneValues(state: BuilderState, meta: Meta, words: NarrowedWords): string[] {
	const tree = treeOf(state.query?.filters);
	if (tree.mode === "any" && tree.children.length > 1) return [];
	return tree.children.flatMap((child) =>
		child.kind === "condition" && namesOne(meta, child.node) ? [words.condition(child.node)] : [],
	);
}

/**
 * The line under the title: the top conditions that hold one value with "is" (two at most),
 * then the dates the answer covers. Empty when there is nothing to say; the page
 * keeps its height so the head does not jump.
 */
export function narrowedTo(
	state: BuilderState,
	meta: Meta,
	answer: QueryAnswer | undefined,
	words: NarrowedWords,
): string {
	const receipt = answer?.receipt;
	const range = receipt?.range;
	const dates =
		receipt === undefined || range === undefined || state.query?.time === undefined
			? []
			: [words.period(range, receipt.calendar.timezone)];
	return [...oneValues(state, meta, words).slice(0, MOST), ...dates].join(words.between);
}
