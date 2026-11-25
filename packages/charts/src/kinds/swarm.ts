import { checkInput, HEADER, keysOf } from "../data/clean";
import { ChartInputError } from "../data/input-error";
import { type Kept, type KeptGiven, once, onceGiven } from "../data/remember";
import { byKey, keyOf, refuseTwins } from "../data/rows";
import type { Env, Header, Measure, ValueIn } from "../data/types";
import { type AllWords, wordsOf } from "../data/words";
import { bare, headerNodes } from "../layout/frame";
import { leftOut } from "../marks/more";
import type { Marked } from "../marks/notes";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { leftOf } from "./row-chart";
import { cleaned, type SwarmPoint as Given, type Placed, withoutValue } from "./swarm-data";
import { sizeKey } from "./swarm-key";
import { layoutOf, type SwarmLayout } from "./swarm-layout";
import {
	dotNodes,
	type Foot,
	footNodes,
	gridNodes,
	keyPaint,
	moreNodes,
	rowNames,
	type SwarmAt,
} from "./swarm-marks";
import { dotNames, medianNotes, withMedian } from "./swarm-names";
import { describeSwarm, type SwarmSaid, stopOf, swarmSaid } from "./swarm-words";

// A swarm: every thing as its own dot along one value axis, piled up where values are close, so
// the picture shows the shape of the spread and still lets a reader point at one thing. A dot's
// place across is exactly its value; only its height moves, by rule (`swarm-pile.ts`), never by
// a simulation. With groups, each is a row lying down, named at the left, all on one axis. Every
// dot is one size, as large as lets every row's pile fit when the plot's height is shared out
// by what each pile needs, so a crowded row is tall and a sparse one short. When even the
// smallest dots do not fit, each dot stands for a handful of points, the same number in every
// row, drawn at their middle value, and the chart says so under the plot; a dot that holds fewer
// is a ring, and the points in focus or named stand alone. A dashed line marks the median of
// each row of three or more points, named over its line; when the rows' dots fit one a point only without those names,
// every row gives up its name's lane, the lines stay, the line under the plot says what they
// are, and the summary says each row's median. Sized, each dot's area shows its point's size,
// and the line under the axis keys it (`swarm-key.ts`).
// Rows that do not fit are left out and named under the axis; a point with no value has no dot
// and is counted under the plot and in the summary. Given no points, or none with a value, or
// no room for a row, it says why where it would be.

/** A point of a swarm as a host gives it: its value and size each a number, decimal text, or null. */
export type SwarmPoint<V extends ValueIn = ValueIn> = Given<V>;

export type SwarmOptions = Header & {
	measure: Measure;
	/**
	 * The measure each point's `size` is in, shown when the rows have room for it: a dot's area
	 * is in proportion to its size from zero up to the largest size, which is drawn widest, and a
	 * dot is never smaller than a pointer can find, so the smallest sizes may share the least. No
	 * size is capped: one very large size draws the rest small, as the data says, and the key
	 * gives the values. A point with no size, or with one below zero, is a hollow dot: the summary
	 * counts the first and names the second with its size, and a pointer is told a size below
	 * zero as such. The line under the axis keys the sizes: two dots at round values and the
	 * measure's name where they fit, else its words ("Dot area: MRR"); and, when a dot is hollow,
	 * a ring and "no MRR" (or "MRR below zero"), else "Ring: no MRR"; with room for one only, the
	 * ring and its words.
	 */
	size?: Measure;
	/**
	 * The points to keep in colour, on a dot of their own, by key (a point's label when it has
	 * no key); the rest are grey. Each is named beside its dot where its name fits, else in its
	 * tooltip and the summary only. When dots must stand for several points, the focused ones
	 * keep their own dots while that fits, and fold into grey handfuls like the rest when it
	 * does not; the summary names every one. A key no point has is refused, and so are two
	 * points of one key: a point's key is its label when it has none.
	 */
	focus?: readonly string[];
	/** Which dots are named: those in focus (the default), or also the few furthest out at each row's ends. */
	label?: "focus" | "ends";
	/** One colour for every dot (the default), or a palette place for each row of a group. */
	colors?: "one" | "group";
	/** The palette place of the chart's own colour. */
	slot?: number;
	/**
	 * What the points are, counted many, in the host's language: "accounts" in "Each dot is 5
	 * accounts". The words' own ("points") when left out.
	 */
	unit?: string;
};

/** The keys swarmChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<SwarmOptions>({
	...HEADER,
	measure: true,
	size: true,
	focus: true,
	label: true,
	colors: true,
	slot: true,
	unit: true,
});

/** The ways the swarm's names and colours may be chosen. */
const CHOICES = { label: ["focus", "ends"], colors: ["one", "group"] } as const;

/**
 * The rows whose medians are drawn as lines and not named over them: the summary names each
 * instead, when there is more than the one row whose median it says anyway.
 */
const unnamedOf = (layout: SwarmLayout, medians: Marked) =>
	layout.rows.length > 1 && medians.names.length === 0 && medians.lines.length > 0
		? withMedian(layout.kept)
		: [];

/**
 * What the line under the plot tells: how many points had no value, how many a dot stands for
 * and whether some stand for fewer, and whether the medians' lines go unnamed.
 */
function footOf(given: number, layout: SwarmLayout, medians: Marked & { drawn: number }): Foot {
	const { count } = layout;
	return {
		missing: given - medians.drawn,
		count,
		fewer: count > 1 && layout.dots.some((one) => one.points.length < count),
		dashed: medians.lines.length > 0 && medians.names.length === 0,
	};
}

/** The points as the swarm reads them: those it can place, in order, those with no value, and every key given. */
type Read = { all: Placed[]; unplaced: ReturnType<typeof withoutValue>; keys: ReadonlySet<string> };

/** Each list of points as read (`once`): a resize reads it no more. */
const READ: KeptGiven<readonly SwarmPoint[], Read> = new WeakMap();
/** What each list of points says that hangs on no size (`swarmSaid`), by its measure. */
const SAID: Kept<readonly Placed[], SwarmSaid> = new WeakMap();

/** The points read: two of one key refused, as a point is found by its key (a focus, a host's `onSelect`). */
function readOf(points: readonly SwarmPoint[]): Read {
	refuseTwins(points, byKey("points", "point"));
	return {
		all: cleaned(points),
		unplaced: withoutValue(points),
		keys: new Set(points.map((point) => keyOf(point))),
	};
}

/**
 * Refuses a focus key that names no point given, with the keys there are: it would grey every
 * dot, as a misspelt key, and say nothing of it.
 */
function refuseUnknownFocus(keys: ReadonlySet<string>, focus: readonly string[] | undefined) {
	const unknown = (focus ?? []).findIndex((key) => !keys.has(key));
	if (unknown < 0) return;
	const some = [...keys].slice(0, 10).join(", ");
	const more = keys.size > 10 ? `, and ${String(keys.size - 10)} more` : "";
	throw new ChartInputError(`focus[${String(unknown)}]`, `Expected a point's key: ${some}${more}.`);
}

/**
 * Why a swarm draws nothing, said where it would be: it was given no points, or none with a
 * value; or it has points to place and no room for a row of them.
 */
function whyBare(given: number, valued: number, words: AllWords): string {
	if (given === 0) return words.noRows;
	return valued === 0 ? words.everyMissing : words.noRoom;
}

/** A swarm of things along one measure, in rows by group when they have groups. */
export function swarmChart(points: readonly SwarmPoint[], options: SwarmOptions, env: Env): Scene {
	checkInput({ what: "points", data: points }, options, env, {
		known: KEYS,
		needs: ["measure"],
		choices: CHOICES,
	});
	const { all, unplaced, keys } = onceGiven(READ, points, [], () => readOf(points));
	const words = wordsOf(env);
	refuseUnknownFocus(keys, options.focus);
	const focus =
		options.focus === undefined || options.focus.length === 0 ? undefined : options.focus;
	const rule = {
		...options,
		focus: focus === undefined ? undefined : new Set(focus),
		ends: options.label === "ends",
	};
	const layout = layoutOf(all, rule, {
		ungrouped: words.swarm.ungrouped,
		median: words.swarm.median,
		env,
	});
	// With no point to place, or no room for a row across or down, the chart is its header and
	// its words, and says only what it was given.
	const roomy = layout.roomy && all.length > 0;
	const size = layout.sizing === undefined ? undefined : options.size;
	const at: SwarmAt = {
		layout,
		measure: options.measure,
		own: seriesPaint(options.slot ?? 0),
		byGroup: options.colors === "group",
		focus: rule.focus,
		words,
		unit: options.unit ?? words.swarm.unit,
		env,
	};
	const medians = medianNotes(at);
	const said = once(SAID, all, [options.measure], () => swarmSaid(all, options.measure));
	const summary = describeSwarm(
		{
			all,
			drawn: layout.kept.flatMap((row) => row.points),
			unplaced,
			given: points.length,
			rows: layout.rows.length,
			grouped: layout.grouped,
			count: layout.count,
		},
		{
			measure: options.measure,
			size,
			focus,
			shown: roomy ? layout.kept.length : 0,
			medians: unnamedOf(layout, medians),
			said,
		},
	);
	if (!roomy) return bare(env, options, summary, whyBare(points.length, all.length, words));
	const left = leftOut(layout.rows, layout.kept);
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		summary,
		...leftOf(left),
		nodes: [
			...headerNodes(env, options),
			...gridNodes(at),
			...medians.lines,
			...dotNodes(at),
			...rowNames(at),
			...medians.names,
			...dotNames({ ...at, ends: rule.ends, taken: medians.taken }),
			...footNodes(
				footOf(points.length, layout, { ...medians, drawn: all.length }),
				at,
				sizeKey(
					{
						sizing: layout.sizing,
						sizes: layout.dots.flatMap((one) => one.first.size ?? []),
						hollow: {
							none: layout.dots.some((one) => one.hollow && one.first.below === undefined),
							below: layout.dots.some((one) => one.hollow && one.first.below !== undefined),
						},
					},
					{ size, paint: keyPaint(at), env },
				),
			),
			...moreNodes(left, at),
		],
		hover: { snap: "nearest", stops: layout.dots.map((one) => stopOf(one, { ...at, size })) },
	};
}
