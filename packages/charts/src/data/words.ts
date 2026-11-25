import type { Bucket, Grain } from "./types";
// The few words a chart draws itself. A host that speaks another language passes its own, and
// every word a chart draws comes from here. A word that goes with a value is a function of
// the value's text, so a language places the two in its own order; `more` is given the count
// itself, since a language may need the number to choose its word. A known gap: the sentences
// of a chart's summary are English, written by each kind; the few that say what a mark on the
// picture means (a hollow dot of a sized chart) say it in this table's English.

export type Words = {
	/** Beside a period still running: its value is not final. */
	soFar: string;
	/** Names the comparison period's value, written as a value: "before $40K". */
	before: (value: string) => string;
	/** Names what a number is read against, by its name or its value: "vs last month". */
	versus: (what: string) => string;
	/** Beside a period the data covers only part of, other than one still running. */
	partial: string;
	/** Says how many rows, panels or series there was no room to draw. */
	more: (count: number) => string;
	/**
	 * Names what there was no room to draw, where it would have been: the first few by name
	 * (`named`), the rest counted (`more`, the count). English when left out. A chart finds how
	 * many names fit by search, not by trying every count, so write it so the line grows as it
	 * names more: part two names by something wider than a digit (", ", " · "), as every
	 * language's list does. Whatever it writes, the line drawn fits.
	 */
	notShown?: (named: readonly string[], more: number) => string;
	/**
	 * In place of the line that names what a chart did not draw, where not one name a reason fits:
	 * how many it did not draw, every one still named in the summary and the reader's table ("5
	 * not drawn"). English when left out.
	 */
	notDrawn?: (count: number) => string;
	/**
	 * Beside a period drawn in one column with others, in a chart of more periods than pixels:
	 * how many periods the column is the average of. English when left out.
	 */
	averaged?: (count: number) => string;
	/** Visible explanation when the plotted columns average several periods. */
	merged?: (count: number, grain: Grain, approximate: boolean) => string;
	/**
	 * Under ranked bars, names what the line on each bar marks (`againstLabel`): "The line on
	 * each bar: 90th percentile". English when left out.
	 */
	against?: (what: string) => string;
	/**
	 * Under a heatmap, names the one cell it outlines: the highest value, or the lowest of a
	 * measure that is better lower. English when left out.
	 */
	best?: (which: "highest" | "lowest") => string;
	/**
	 * The name of what the smallest parts of a whole fold into when there is no room for each:
	 * a treemap's cell, a parts bar's segment. English when left out.
	 */
	other?: string;
	/**
	 * Other's name with how many parts it holds, where that fits: "Other (4)", on a treemap's
	 * cell, a parts bar's segment, a flow's node. English when left out.
	 */
	holds?: (count: number) => string;
	/** In a part's tooltip: its share of the whole it is part of. English when left out. */
	share?: string;
	/**
	 * The name of a host's own Other with how many more parts were folded into it, in a parts
	 * bar or a stack: "Other +3". English when left out.
	 */
	otherPlus?: (other: string, count: number) => string;
	/**
	 * Said of a value below zero in a whole, which has no length there and is not drawn: in a
	 * parts bar's rows, in a stack's tooltip. English when left out.
	 */
	belowZero?: string;
	/** A whole's total: over a parts bar's right end, beside a stacked row's name. English when left out. */
	total?: (value: string) => string;
	/**
	 * Where the plot would be, on a chart of the parts of a whole, a stack, a flow or a swarm
	 * given no rows: why it draws nothing. English when left out.
	 */
	noRows?: string;
	/** Where the plot would be, on a stack, a flow or a swarm whose every value is missing. English when left out. */
	everyMissing?: string;
	/** Where the plot would be, on a stack or a flow with no value above zero to draw. English when left out. */
	noneAbove?: string;
	/**
	 * Where the plot would be, on a parts bar, a treemap or a flow of a measure that does not add
	 * up (a rate, an average): it has no whole, so no part or path is drawn. English when left out.
	 */
	notWhole?: string;
	/**
	 * In place of `share`, in a parts bar's or a treemap's tooltip and table, when a part of the
	 * whole has no value: the share is of the parts with one. English when left out.
	 */
	shareOfValued?: string;
	/**
	 * Beside a value in a stack's tooltip, in a row with a part that has no value: its share of
	 * the parts with one, written as a percent. English when left out.
	 */
	ofValued?: (percent: string) => string;
	/**
	 * Said of a part with no value in a whole whose shares are written, which leave it out: in a
	 * parts bar's rows and the table a screen reader reads. English when left out.
	 */
	unshared?: string;
	/**
	 * Under a chart of a whole that writes shares, names the parts with no value, which the shares
	 * leave out: the first few by name and the rest counted, written as `notShown` is. English
	 * when left out.
	 */
	notInShares?: (named: readonly string[], more: number) => string;
	/** Said of a treemap's part too small to draw even beside the others, in the table a screen reader reads. English when left out. */
	tooSmall?: string;
	/**
	 * Said beside the value of a part a stack of a measure that does not add up does not draw,
	 * past the palette's colours, in its tooltip and the table a screen reader reads: "not
	 * shown". English when left out.
	 */
	unshown?: string;
	/**
	 * In place of `share`, in a parts bar's or a treemap's tooltip and table, when a part of the
	 * whole is below zero: the share is of the parts above zero. English when left out.
	 */
	shareOfAbove?: string;
	/**
	 * Beside a value in a stack's tooltip, in a row with a value below zero: its share of the
	 * values above zero, written as a percent. English when left out.
	 */
	ofAbove?: (percent: string) => string;
	/**
	 * Under a chart, names the values below zero it does not draw (a part of a whole, a stack's
	 * value, a flow's path): the first few by name and the rest counted, written as `notShown` is
	 * ("Below zero: Refunds"). English when left out.
	 */
	belowZeros?: (named: readonly string[], more: number) => string;
	/**
	 * Under a chart, names the parts or paths of zero, which have no size to draw: the first few
	 * by name and the rest counted, written as `notShown` is ("Zero: Fees"). English when left out.
	 */
	zeros?: (named: readonly string[], more: number) => string;
	/**
	 * Under a treemap, names the parts too small to draw even together: the first few by name and
	 * the rest counted, written as `notShown` is ("Too small to draw: Gamma"). English when left out.
	 */
	tooSmalls?: (named: readonly string[], more: number) => string;
	/**
	 * Where the plot would be, on a chart of a whole, a stack, a flow or a swarm that has data and
	 * no room to draw it, or no room to name every colour it would draw. English when left out.
	 */
	noRoom?: string;
	/**
	 * A value known only to be at least what is written, as a flow's node that a path with no
	 * value enters or leaves: in its tooltip and the table a screen reader reads ("at least
	 * 1,300"). Its label writes "≥ 1,300". English when left out.
	 */
	atLeast?: (value: string) => string;
	/**
	 * Under a flow, names the paths with no value, which no share the flow writes could have left
	 * out (it writes none of a whole they are part of): the first few by name and the rest
	 * counted, written as `notShown` is ("No value: Team to Churned"). English when left out.
	 */
	noValues?: (named: readonly string[], more: number) => string;
	/**
	 * Said of a value that is missing: a flow's path with no value, in its table; a part with no
	 * value in a parts bar's rows, when no share is written; and, to a screen reader, a value a
	 * stop's row lacks, as the keyboard reaches the stop ("Paused no value"), unless `<Chart
	 * noValue>` says it another way. English when left out.
	 */
	unvalued?: string;
	/**
	 * Under a flow, names the nodes the host lists that no link has, so not drawn (a stage with no
	 * rows this period, or a misspelt key): the first few by name and the rest counted, written as
	 * `notShown` is ("No paths: Paused"). English when left out.
	 */
	noPaths?: (named: readonly string[], more: number) => string;
	/** Said of a flow's node no link has in the table a screen reader reads ("no paths"). English when left out. */
	pathless?: string;
	/**
	 * Said where a flow's node with no path into it would have its share of its source, in the
	 * table a screen reader reads ("no source"). English when left out.
	 */
	noSource?: string;
	/**
	 * Said where a share would be that is not known, in the table a screen reader reads: of a
	 * flow's node known only to be at least its value, of a whole that is, or of a node that holds
	 * more than came to it ("not known"). English when left out.
	 */
	notKnown?: string;
	/**
	 * Beside a flow's node in its tooltip and the table a screen reader reads, when the node wears
	 * an outcome's colour: the outcome, so its colour is not the only way to tell good from bad.
	 * A node that stands for one says it ("worse outcome", for Left); a node whose every source
	 * wears one, and so wears it too, says where it came from (`after`: "after a worse outcome").
	 * English when left out.
	 */
	outcome?: (tone: "good" | "bad" | "neutral", after: boolean) => string;
	/**
	 * Under a swarm whose dots are sized, when its key's dots find no room: what a dot's area
	 * stands for, by the size's measure ("Dot area: MRR"). English when left out.
	 */
	dotArea?: (name: string) => string;
	/**
	 * Under a swarm whose dots are sized, after the ring its key draws when a point has no size,
	 * so a hollow dot: what the ring stands for, by the size's measure ("no MRR"). English when
	 * left out.
	 */
	noSize?: (name: string) => string;
	/** The same in words alone, when the key's marks find no room ("Ring: no MRR"). English when left out. */
	ringNoSize?: (name: string) => string;
	/**
	 * Under a swarm whose dots are sized, after the ring its key draws when a point's size is
	 * below zero, which no area can show, so a hollow dot: what the ring stands for ("MRR below
	 * zero"); after `noSize` when both are drawn. English when left out.
	 */
	sizeBelow?: (name: string) => string;
	/** The same in words alone ("Ring: MRR below zero"). English when left out. */
	ringSizeBelow?: (name: string) => string;
	funnel: {
		/** Between two steps: the share of the step above that went on, written as a percent. */
		continues: (percent: string) => string;
		/** Beside the step that loses the most. */
		largestDrop: string;
		/** Beside a step's value: its share of the first step, written as a percent. */
		ofAll: (percent: string) => string;
		/** In a step's tooltip: its share of the first step, and of the step before. */
		ofFirstStep: (percent: string) => string;
		ofStepBefore: (percent: string) => string;
	};
	waterfall: {
		/** In a row's tooltip: the running total after it, written as a value. */
		runningTotal: (value: string) => string;
	};
	histogram: {
		/** Names how many values a bin holds. */
		count: string;
		/** Names a bin by its two edges, as a pointer's title: "400 to 450". */
		range: (from: string, to: string) => string;
	};
	/** A flow's words. English when left out. */
	flow?: {
		/** A path's title in a tooltip: "Kept to Discount". */
		link: (from: string, to: string) => string;
		/** In a node's tooltip: its share of the whole first stage. */
		ofAll: string;
		/**
		 * In a tooltip: a node's share of all that passed through the nodes it came from, or a
		 * path's of all that passed through the node it leaves, the name of that node written
		 * beside it. Both are of a node's value, so a node and the one path into it say one number.
		 */
		ofSource: string;
	};
	/**
	 * A swarm's words. English when left out. A handful's values in its tooltip, lowest and
	 * highest, are written as a bin's two edges are (`histogram.range`).
	 */
	swarm?: {
		/** Over a row's median line, before its value: "median 4.2h". */
		median: string;
		/** Under the plot, when the medians' lines are drawn and not named over them: "Dashed lines: median". */
		dashed: string;
		/** Names the row of points that have no group, among rows of groups. */
		ungrouped: string;
		/** In a dot's tooltip: what its group is called. */
		group: string;
		/** Under the plot: how many points have no value, and so no dot. */
		noValue: (count: number) => string;
		/** What the points are, counted many, unless the chart names them (its `unit`): "points". */
		unit: string;
		/** Under the plot, when each dot stands for a handful: "Each dot is 5 accounts". */
		perDot: (count: number, unit: string) => string;
		/** The same, shorter, where `perDot` does not fit whole: "5 per dot". */
		perDotShort: (count: number) => string;
		/** Under the plot, after it, when some dot stands for fewer: "a ring holds fewer". */
		fewer: string;
		/** A handful's tooltip title: how many points it holds, "5 accounts". */
		handful: (count: number, unit: string) => string;
	};
};

/** Some names and a count of the rest, as an English line lists them: "A, B, 3 more". */
const listed = (named: readonly string[], more: number) =>
	[...named, ...(more > 0 ? [`${String(more)} more`] : [])].join(", ");

/** Every word a chart draws: a host's table with English for each word added since it was written. */
export type AllWords = Required<Words>;

export const ENGLISH: AllWords = {
	soFar: "so far",
	before: (value) => `before ${value}`,
	versus: (what) => `vs ${what}`,
	partial: "part of the period",
	more: (count) => `and ${String(count)} more`,
	notShown: (named, more) =>
		`Not shown: ${[...named, ...(more > 0 ? [`${String(more)} more`] : [])].join(", ")}`,
	notDrawn: (count) => `${String(count)} not drawn`,
	averaged: (count) => `drawn as an average of ${String(count)}`,
	merged: (count, grain, approximate) =>
		"Each column is the average of " +
		(approximate ? "about " : "") +
		String(count) +
		" " +
		grain +
		(count === 1 ? "" : "s"),
	against: (what) => `The line on each bar: ${what}`,
	best: (which) => (which === "highest" ? "Highest" : "Lowest"),
	other: "Other",
	holds: (count) => `Other (${String(count)})`,
	share: "Share of total",
	otherPlus: (other, count) => `${other} +${String(count)}`,
	belowZero: "below zero, not drawn",
	total: (value) => `Total ${value}`,
	noRows: "No rows",
	everyMissing: "Every value is missing",
	noneAbove: "No value above zero",
	notWhole: "These values do not add up to a whole",
	shareOfValued: "Share of those with a value",
	ofValued: (percent) => `${percent} of those with a value`,
	unshared: "no value, not in the shares",
	notInShares: (named, more) =>
		`No value, not in the shares: ${[...named, ...(more > 0 ? [`${String(more)} more`] : [])].join(", ")}`,
	tooSmall: "too small to draw",
	unshown: "not shown",
	shareOfAbove: "Share of those above zero",
	ofAbove: (percent) => `${percent} of those above zero`,
	belowZeros: (named, more) => `Below zero: ${listed(named, more)}`,
	zeros: (named, more) => `Zero: ${listed(named, more)}`,
	tooSmalls: (named, more) => `Too small to draw: ${listed(named, more)}`,
	noRoom: "Too small to draw",
	atLeast: (value) => `at least ${value}`,
	noValues: (named, more) =>
		`No value: ${[...named, ...(more > 0 ? [`${String(more)} more`] : [])].join(", ")}`,
	unvalued: "no value",
	noPaths: (named, more) =>
		`No paths: ${[...named, ...(more > 0 ? [`${String(more)} more`] : [])].join(", ")}`,
	pathless: "no paths",
	noSource: "no source",
	notKnown: "not known",
	outcome: (tone, after) =>
		`${after ? "after a " : ""}${{ good: "better", bad: "worse", neutral: "neutral" }[tone]} outcome`,
	dotArea: (name) => `Dot area: ${name}`,
	noSize: (name) => `no ${name}`,
	ringNoSize: (name) => `Ring: no ${name}`,
	sizeBelow: (name) => `${name} below zero`,
	ringSizeBelow: (name) => `Ring: ${name} below zero`,
	funnel: {
		continues: (percent) => `${percent} continue`,
		largestDrop: "largest drop",
		ofAll: (percent) => `${percent} of all`,
		ofFirstStep: (percent) => `${percent} of the first step`,
		ofStepBefore: (percent) => `${percent} of the step before`,
	},
	waterfall: { runningTotal: (value) => `running total ${value}` },
	histogram: { count: "Count", range: (from, to) => `${from} to ${to}` },
	flow: {
		link: (from, to) => `${from} to ${to}`,
		ofAll: "Share of all",
		ofSource: "Share of source",
	},
	swarm: {
		median: "median",
		dashed: "Dashed lines: median",
		ungrouped: "No group",
		group: "Group",
		noValue: (count) => `No value: ${String(count)} ${count === 1 ? "point" : "points"}`,
		unit: "points",
		perDot: (count, unit) => `Each dot is ${String(count)} ${unit}`,
		perDotShort: (count) => `${String(count)} per dot`,
		fewer: "a ring holds fewer",
		handful: (count, unit) => `${String(count)} ${unit}`,
	},
};

/**
 * The words a chart is drawn with: the host's, else English. A word added to the table after a
 * host wrote its own is optional there, and is English until the host gives it.
 */
export const wordsOf = (env: { words?: Words }): AllWords => ({ ...ENGLISH, ...env.words });

/**
 * What is said beside a bucket the data covers only part of, wherever its name is written: a
 * stop's, a heatmap's column, a table's row.
 */
export const periodNote = (bucket: Bucket | undefined, words: AllWords) =>
	bucket?.partial === undefined
		? undefined
		: bucket.partial === "start"
			? words.partial
			: words.soFar;
