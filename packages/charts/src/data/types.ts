import type { TextMeasurer } from "../text/measure";

// What a chart is given. It is close to what a semantic layer's answer already knows: each
// series carries how its values read, whether they may be added up, and its place in the
// palette; time is a list of buckets with their instants, and the one still running says so.

/** A value to draw; null where there is none, which leaves a gap and is never drawn as zero. */
export type Value = number | null;

/** How a measure's values read and what they mean. */
export type Measure = {
	label: string;
	/** A short form for an axis: 12K, $1.2M. */
	tick: (value: number) => string;
	/** The full form, for a label or a tooltip. */
	text: (value: number) => string;
	/** Counts: the axis steps in whole numbers. */
	whole?: boolean;
	/** False for a rate or an average: its values are never stacked or summed. */
	additive?: boolean;
	/** Which way is good, so a change can be read as better or worse. */
	better?: "up" | "down";
};

export type Series = {
	key: string;
	label: string;
	/** One value per place on the x axis. */
	values: readonly Value[];
	measure: Measure;
	/** Its place in the palette. It follows the series: a filter repaints no survivor. */
	slot?: number;
	/** Its own colour, over the palette's. */
	color?: string;
	/** The same series over the comparison period, place for place. */
	previous?: readonly Value[];
	/** Everything a limit folded together: drawn last, in the quiet grey. */
	other?: boolean;
};

export type Grain = "hour" | "day" | "week" | "month" | "quarter" | "year";

/**
 * A time bucket: its name (a local date, or an hour's instant), its first instant and the first
 * instant after it, in milliseconds, and whether the data covers only part of it.
 */
export type Bucket = {
	label: string;
	from: number;
	to: number;
	partial?: "start" | "end" | "both";
};

export type TimeX = {
	kind: "time";
	grain: Grain;
	buckets: readonly Bucket[];
	/** The zone hour buckets are named in; day and longer buckets name local dates already. */
	zone?: string;
};

export type CategoryX = { kind: "category"; labels: readonly string[] };

/** Series over one x axis. */
export type Table = { x: TimeX | CategoryX; series: readonly Series[] };

/** Series over time. */
export type TimeTable = { x: TimeX; series: readonly Series[] };

/** The few words a chart says itself. */
export type Words = {
	/** Beside a period still running: its value is not final. */
	soFar: string;
	/** Names the comparison period's value. */
	before: string;
	/** Names a total. */
	total: string;
	/** Beside a period the data covers only part of, other than one still running. */
	partial: string;
	/** Says how many rows or series there was no room to draw. */
	more: (count: number) => string;
	/** Between two funnel steps: the share of the step above that went on, written as a percent. */
	continues: (percent: string) => string;
	/** Beside the funnel step that loses the most. */
	largestDrop: string;
	/** Beside a funnel step's value: its share of the first step, written as a percent. */
	ofAll: (percent: string) => string;
	/** In a funnel step's tooltip: its share of the first step. */
	ofFirstStep: (percent: string) => string;
	/** In a funnel step's tooltip: its share of the step before. */
	ofStepBefore: (percent: string) => string;
	/** In a waterfall row's tooltip: the running total after it, written as a value. */
	runningTotal: (value: string) => string;
	/** Names how many values a histogram's bin holds. */
	count: string;
};

export const ENGLISH: Words = {
	soFar: "so far",
	before: "before",
	total: "Total",
	partial: "part of the period",
	more: (count) => `and ${String(count)} more`,
	continues: (percent) => `↓ ${percent} continue`,
	largestDrop: "largest drop",
	ofAll: (percent) => `${percent} of all`,
	ofFirstStep: (percent) => `${percent} of the first step`,
	ofStepBefore: (percent) => `${percent} of the step before`,
	runningTotal: (value) => `running total ${value}`,
	count: "Count",
};

/** Where a chart is drawn: its size, how wide a text is, the reader's locale and words. */
export type Env = {
	width: number;
	height: number;
	measure: TextMeasurer;
	locale?: string;
	words?: Words;
};

/** What a chart says of itself, drawn inside it so a saved picture stands alone. */
export type Header = { title?: string; subtitle?: string; source?: string };

/** A value marked across the plot: a goal, an average, a limit. */
export type Reference = { value: number; label: string };

/** A moment marked on a time axis: a launch, a price change. */
export type EventMark = { at: number; label: string };
