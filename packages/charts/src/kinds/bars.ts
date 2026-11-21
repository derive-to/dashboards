import { checkInput, HEADER, keysOf } from "../data/clean";
import type { Env, Header, Measure, ValueIn } from "../data/types";
import { wordsOf } from "../data/words";
import { bare, headerNodes } from "../layout/frame";
import type { Scene } from "../scene/types";
import { paintsOf, seriesPaint } from "../theme";
import { type BarSort, cleaned, type BarRow as Given, ordered } from "./bars-data";
import { layoutOf } from "./bars-layout";
import { rowNodes } from "./bars-marks";
import { describeBars, stopOf } from "./bars-words";
import { hasRoom, leftOf, leftOut, rowsMore, rowsZero, sizingOf, wantsOf } from "./row-chart";

// Ranked bars: one row per category, lying down so every name has room to be read, sorted by
// value, each bar with its number at its end. There is no axis to look across to: the numbers
// are on the bars, all of them or, when the widest has no room, none. A tick on a bar marks
// what it is read against (the average of all, a goal). When the rows do not all fit, the first
// are kept, and a row in focus is never the one left out.

export type { BarSort } from "./bars-data";

/** A row of a ranked bar chart as a host gives it: its value a number, decimal text, or null. */
export type BarRow<V extends ValueIn = ValueIn> = Given<V>;

export type BarOptions = Header & {
	measure: Measure;
	/** By value, largest first (the default), or in the order given. */
	sort?: BarSort;
	/** The rows to keep in colour, by key (a row's label when it has no key); the others are grey context. */
	focus?: readonly string[];
	/** The name of what the ticks mark, said before its value in the tooltip: "vs all plans 30%". */
	againstLabel?: string;
	/** The palette place of the bars' colour. */
	slot?: number;
};

/** The keys barChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<BarOptions>({
	...HEADER,
	measure: true,
	sort: true,
	focus: true,
	againstLabel: true,
	slot: true,
});

/** Ranked bars of one measure by category. */
export function barChart(rows: readonly BarRow[], options: BarOptions, env: Env): Scene {
	checkInput({ what: "rows", data: rows }, options, env, { known: KEYS, needs: ["measure"] });
	const { measure, focus } = options;
	const all = ordered(cleaned(rows, measure), options.sort);
	if (env.sizing === true) {
		const drawn = all.some((row) => row.value !== null);
		return sizingOf(env, { header: options }, { count: all.length, drawn });
	}
	const layout = layoutOf(all, options, env);
	const { frame, reach, x, kept, moreSlot, drawn, write, plot } = layout;
	// With nothing to draw, or no room for a row, the chart is its header and its words, and
	// says of its rows only how many it was given.
	// A bar is drawn only with its number: a chart with room for none draws none.
	const roomy = hasRoom(frame, reach, drawn) && write !== undefined;
	const summary = describeBars(all, { shown: roomy ? kept.length : 0, measure, focus });
	if (!roomy) return bare(env, options, summary);
	const own = seriesPaint(options.slot ?? 0);
	const tones = paintsOf(all, own);
	const paints = new Map(all.map((row, i) => [row, tones[i] ?? own]));
	const at = { frame, x, measure, focus, own, paints, write, env };
	const placed = kept.map(({ row, slot }) => ({ row, slot, nodes: rowNodes(row, slot, at) }));
	const left = leftOut(
		all,
		placed.map(({ row }) => row),
	);
	// The line on each bar is named under the chart: a mark with no name says nothing.
	const { againstLabel } = options;
	const marked = placed.some(({ row }) => row.against !== undefined);
	return {
		width: env.width,
		height: env.height,
		plot,
		natural: frame.natural,
		summary,
		...(marked && againstLabel !== undefined
			? { footnote: wordsOf(env).against(againstLabel) }
			: {}),
		...leftOf(left),
		...wantsOf(frame),
		nodes: [
			...headerNodes(env, options),
			...placed.flatMap(({ nodes }) => nodes),
			...rowsZero(
				placed.map(({ slot }) => slot),
				{ frame, x, plot },
			),
			...rowsMore(left, { frame, env, slot: moreSlot }),
		],
		hover: {
			snap: "y",
			stops: placed.map(({ row, slot, nodes }) =>
				stopOf(row, slot, { ...at, againstLabel: options.againstLabel, nodes }),
			),
		},
	};
}
