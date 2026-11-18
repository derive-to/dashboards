// The few words a chart draws itself. A host that speaks another language passes its own, and
// every word a chart draws comes from here. A word that goes with a value is a function of
// the value's text, so a language places the two in its own order; `more` is given the count
// itself, since a language may need the number to choose its word. A known gap: the sentences
// of a chart's summary are English, written by each kind, and use none of these words.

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
};

export const ENGLISH: Words = {
	soFar: "so far",
	before: (value) => `before ${value}`,
	versus: (what) => `vs ${what}`,
	partial: "part of the period",
	more: (count) => `and ${String(count)} more`,
	funnel: {
		continues: (percent) => `${percent} continue`,
		largestDrop: "largest drop",
		ofAll: (percent) => `${percent} of all`,
		ofFirstStep: (percent) => `${percent} of the first step`,
		ofStepBefore: (percent) => `${percent} of the step before`,
	},
	waterfall: { runningTotal: (value) => `running total ${value}` },
	histogram: { count: "Count", range: (from, to) => `${from} to ${to}` },
};

/** The words a chart is drawn with: the host's, else English. */
export const wordsOf = (env: { words?: Words }): Words => env.words ?? ENGLISH;
