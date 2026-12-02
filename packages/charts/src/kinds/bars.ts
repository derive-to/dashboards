import { checkInput, HEADER, keysOf } from "../data/clean";
import { type Points, percentText } from "../data/format";
import type { Env, Header, Measure, Reference, ValueIn } from "../data/types";
import { bare, headerNodes } from "../layout/frame";
import type { Scene } from "../scene/types";
import { paintsOf, seriesPaint } from "../theme";
import { type BarSort, cleaned, type BarRow as Given, ordered } from "./bars-data";
import { type BarLayout, layoutOf, rowRule } from "./bars-layout";
import { axisNodes, baseNodes } from "./bars-level";
import { type BarAt, rowNodes } from "./bars-marks";
import { againstOf, type Says } from "./bars-read";
import { describeBars, footnoteOf, stopOf, type Wording } from "./bars-words";
import { hasRoom, leftOf, leftOut, rowsMore, sizingOf, wantsOf } from "./row-chart";

// Ranked bars: one row per category, lying down so every name has room to be read, sorted by
// value, each bar with its number at its end. There is no axis to look across to: the numbers
// are on the bars, all of them or, when the widest has no room, none. A tick on a bar marks
// what it is read against (the average of all, a goal). When the rows do not all fit, the first
// are kept, and a row in focus is never the one left out. Three options read the bars another
// way: each against a goal of its own (`goal`), all around one level (`around`), or packed
// close with each name inside its bar (`names`).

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
	/**
	 * Each row's `against` is a goal: a band is drawn to it and the gap is judged. Where the
	 * measure says down is better the goal is a limit to stay under, and its tick stands alone,
	 * with no band. Refused with `around`, and with names inside the bars.
	 */
	goal?: boolean;
	/**
	 * Where each row's name is written: in a column beside the bars (the default), or inside each
	 * bar, with the rows packed close. With a value below zero, or around a level, a bar runs
	 * left, where a name cannot sit: the names are then beside the bars.
	 */
	names?: "beside" | "inside";
	/**
	 * The level every bar is read around: bars start there, and each carries its signed
	 * difference. A row's own `against` is refused with it: a bar is read against one thing.
	 */
	around?: Reference;
	/** How a share's difference is written: "4 pts". */
	points?: Points;
};

/** The keys barChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<BarOptions>({
	...HEADER,
	measure: true,
	sort: true,
	focus: true,
	againstLabel: true,
	slot: true,
	goal: true,
	names: true,
	around: true,
	points: true,
});

/** Where ranked bars may write their names: another kind's places for names are not theirs. */
const CHOICES = { names: ["beside", "inside"] };

/** What a chart with room is drawn from: where its rows go, its words, and what was asked. */
type Drawing = {
	options: BarOptions;
	env: Env;
	layout: BarLayout;
	wording: Wording;
	summary: string;
};

/** The chart drawn: its rows, the line they start at, and what a pointer finds on each. */
function sceneOf(all: readonly Given[], drawing: Drawing): Scene {
	const { options, env, layout, wording, summary } = drawing;
	const { frame, plot } = layout;
	const own = seriesPaint(options.slot ?? 0);
	const tones = paintsOf(all, own);
	const paints = new Map(all.map((row, i) => [row, tones[i] ?? own]));
	const at: BarAt = { ...wording, ...layout, own, paints, env };
	const placed = layout.kept.map(({ row, slot }) => ({
		row,
		slot,
		nodes: rowNodes(row, slot, at),
	}));
	const drawn = placed.map(({ row }) => row);
	const left = leftOut(all, drawn);
	// The mark on each bar is named under the chart: a mark with no name says nothing.
	const footnote = footnoteOf(drawn, { ...wording, env });
	return {
		width: env.width,
		height: env.height,
		plot,
		natural: frame.natural,
		summary,
		...(footnote === undefined ? {} : { footnote }),
		...leftOf(left),
		...wantsOf(frame),
		nodes: [
			...headerNodes(env, options),
			...axisNodes(layout, { says: wording, env }),
			...placed.flatMap(({ nodes }) => nodes),
			...baseNodes(layout, { against: wording.against, says: wording, env }),
			...rowsMore(left, { frame, env, slot: layout.moreSlot }),
		],
		hover: {
			snap: "y",
			stops: placed.map(({ row, slot, nodes }) =>
				stopOf(row, slot, { ...at, againstLabel: options.againstLabel, nodes }),
			),
		},
	};
}

/** Ranked bars of one measure by category. */
export function barChart(rows: readonly BarRow[], options: BarOptions, env: Env): Scene {
	checkInput({ what: "rows", data: rows }, options, env, {
		known: KEYS,
		needs: ["measure"],
		choices: CHOICES,
	});
	const { measure, focus } = options;
	const clean = cleaned(rows, measure);
	const against = againstOf(options, clean);
	const all = ordered(clean, options.sort);
	if (env.sizing === true) {
		const drawn = all.some((row) => row.value !== null);
		return sizingOf(env, rowRule(all, options, against), { count: all.length, drawn });
	}
	// One percent writer for the chart, made when a share of a goal is first written.
	const percent = (share: number) => percentText(env.locale)(share);
	const says: Says = {
		measure,
		points: options.points ?? (options.goal === true ? measure.points : undefined),
		percent,
	};
	const layout = layoutOf(all, options, { env, against, says });
	const wording = { ...says, focus, against, againstLabel: options.againstLabel };
	// With nothing to draw, or no room for a row, the chart is its header and its words, and
	// says of its rows only how many it was given.
	// The labelled level axis still identifies each side if the row numbers cannot fit.
	// The tooltip and table keep the exact values.
	const readable = layout.write !== undefined || layout.around !== undefined;
	const roomy = hasRoom(layout.frame, layout.reach, layout.drawn) && readable;
	const summary = describeBars(all, { ...wording, shown: roomy ? layout.kept.length : 0 });
	if (!roomy) return bare(env, options, summary);
	return sceneOf(all, { options, env, layout, wording, summary });
}
