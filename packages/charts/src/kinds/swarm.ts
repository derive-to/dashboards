import { type Checked, checkInput, drawable, HEADER, keysOf } from "../data/clean";
import { ChartInputError } from "../data/input-error";
import { type Kept, once } from "../data/remember";
import { byKey, keyOf, refuseTwins } from "../data/rows";
import type { Env, Header, Measure, ValueIn } from "../data/types";
import { type AllWords, wordsOf } from "../data/words";
import { bare, headerNodes } from "../layout/frame";
import { leftOut, unseenOf } from "../marks/more";
import type { Marked } from "../marks/notes";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { leftOf } from "./row-chart";
import { cleaned, type SwarmPoint as Given, type Placed, withoutValue } from "./swarm-data";
import { keyDrawn, type SizeKey, sizeKey } from "./swarm-key";
import { layoutOf, type SwarmLayout } from "./swarm-layout";
import {
	dotNodes,
	type Foot,
	type FootWay,
	footChosen,
	footNodes,
	gridNodes,
	keyPaint,
	moreNodes,
	rowNames,
	type SwarmAt,
} from "./swarm-marks";
import { dotNames, medianNotes, withMedian } from "./swarm-names";
import { describeSwarm, type SwarmSaid, stopOf, swarmSaid, unplacedRows } from "./swarm-words";

// A swarm: every thing as its own dot along one value axis, piled up where values are close, so
// the picture shows the shape of the spread and still lets a reader point at one thing. A dot's
// place across is exactly its value; only its height moves, by rule (`swarm-pile.ts`), never by
// a simulation. The axis runs from the lowest value to the highest, never further, so the dots
// fill the plot. With groups, each is a row lying down, named at the left, all on one axis.
// Every dot is one size, as large as lets every row's pile fit when the plot's height is shared
// out by what each pile needs, so a crowded row is tall and a sparse one short. When even the
// smallest dots do not fit, each dot stands for a handful of up to the same number of points in
// every row, no further apart than a dot is wide, drawn at the middle of their values, so every
// dot holds its points, the ends too; the chart says so under the plot, a dot that holds fewer
// is a ring, and the points in focus or named stand alone. A dashed line marks the median of
// each row of three or more points, named over its line; when the rows' dots fit one a point
// only without those names, every row gives up its name's lane, the lines stay, the line under
// the plot says what they are, and the summary says each row's median; with no room in that
// line to say it, no line is drawn. Sized, each dot's area shows its point's size, and the line
// under the axis keys it (`swarm-key.ts`). Rows that do not fit are left out and named under
// the axis; a point with no value has no dot and is counted under the plot and in the summary.
// Given no points, or none with a value, or no room for a row, it says why where it would be.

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
	 * zero as such. The line under the axis keys the sizes: two dots at the true areas of a small
	 * round value and the round value at or just under the largest, and the measure's name, the
	 * line as tall as its larger dot needs where the rows keep their room with it; else its words
	 * ("Dot area: MRR"); and, when a dot is hollow, a ring and "no MRR" (or "MRR below zero"),
	 * else "Ring: no MRR"; with room for one only, the ring and its words. Points given sizes with
	 * no `size` are refused.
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
	/** The palette place of the chart's own colour: a whole number from 0 to 5. */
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

/** No median lines, and no names over them. */
const NO_MEDIANS: Marked = { lines: [], names: [], taken: [] };

/**
 * The medians drawn and the line under the plot: the line chosen first (`footChosen`), and the
 * medians' lines drawn unnamed only when it says what they are. With no room for that, no line
 * is drawn: a dashed line nothing explains misleads, and the summary names each median.
 */
function underOf(
	wanted: Marked,
	at: SwarmAt & { given: number; drawn: number; key: SizeKey | undefined },
): { medians: Marked; under: FootWay } {
	const foot = footOf(at.given, at.layout, { ...wanted, drawn: at.drawn });
	const under = footChosen(foot, at, at.key);
	return { medians: foot.dashed && !under.dashed ? NO_MEDIANS : wanted, under };
}

/** The key to a sized swarm's dots, from the dots drawn, its dots where the line has room for them. */
const sizeKeyOf = (at: SwarmAt, size: Measure | undefined): SizeKey | undefined =>
	sizeKey(keyDrawn(at.layout), { size, paint: keyPaint(at), env: at.env, room: at.layout.key });

/**
 * The points as the swarm reads them: those it can place, in order, those with no value, every
 * key given, and the place of the first point given a size (none when none is).
 */
type Read = {
	all: Placed[];
	unplaced: ReturnType<typeof withoutValue>;
	keys: ReadonlySet<string>;
	sized: number;
};

/** Each list of points as read, while it holds what it held (`once`, by the list as checked): a resize reads it no more. */
const READ: Kept<Checked<readonly SwarmPoint[]>, Read> = new WeakMap();
/** What each list of points says that hangs on no size (`swarmSaid`), by its measure. */
const SAID: Kept<readonly Placed[], SwarmSaid> = new WeakMap();

/** The points read: two of one key refused, as a point is found by its key (a focus, a host's `onSelect`). */
function readOf(points: readonly SwarmPoint[]): Read {
	refuseTwins(points, byKey("points", "point"));
	const all = cleaned(points);
	return {
		all,
		unplaced: withoutValue(points),
		keys: new Set(points.map((point) => keyOf(point))),
		sized: points.findIndex((point, i) => drawable(point.size, "points[#].size", i) !== null),
	};
}

/**
 * Refuses points given sizes with no measure to draw them by: a host that maps each point's size
 * and leaves the option out would get dots all of one size, and no word of why.
 */
function refuseUnsized(sized: number, size: Measure | undefined) {
	if (size !== undefined || sized < 0) return;
	throw new ChartInputError(
		"size",
		`Expected a measure for the points' sizes: points[${String(sized)}] has a size. Pass size: measure("…") to draw them, or leave the points' size out.`,
	);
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

/**
 * The points with no value as rows of the reader's table (`unplacedRows`), their value keyed as
 * a dot's of one point is, or as a handful's span when every dot is a handful.
 */
const unplacedOf = (unplaced: Read["unplaced"], at: { layout: SwarmLayout; words: AllWords }) =>
	unplacedRows(unplaced, {
		value: at.layout.dots.some((one) => one.points.length === 1) ? "value" : "range",
		grouped: at.layout.grouped,
		words: at.words,
	});

/** A swarm of things along one measure, in rows by group when they have groups. */
export function swarmChart(points: readonly SwarmPoint[], options: SwarmOptions, env: Env): Scene {
	const checked = checkInput({ what: "points", data: points }, options, env, {
		known: KEYS,
		needs: ["measure"],
		choices: CHOICES,
		slot: true,
	});
	const { all, unplaced, keys, sized } = once(READ, checked, [], () => readOf(points));
	const words = wordsOf(env);
	refuseUnknownFocus(keys, options.focus);
	refuseUnsized(sized, options.size);
	const focus =
		options.focus === undefined || options.focus.length === 0 ? undefined : options.focus;
	const rule = {
		...options,
		focus: focus === undefined ? undefined : new Set(focus),
		ends: options.label === "ends",
	};
	const layout = layoutOf(all, rule, { words, env });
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
	const wanted = medianNotes(at);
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
			medians: unnamedOf(layout, wanted),
			said,
		},
	);
	if (!roomy) return bare(env, options, summary, whyBare(points.length, all.length, words));
	const left = leftOut(layout.rows, layout.kept);
	const { medians, under } = underOf(wanted, {
		...at,
		given: points.length,
		drawn: all.length,
		key: sizeKeyOf(at, size),
	});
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
			...footNodes(under, at),
			...moreNodes(left, at),
		],
		hover: {
			snap: "nearest",
			stops: layout.dots.map((one) => stopOf(one, { ...at, size })),
			...unseenOf(unplacedOf(unplaced, { layout, words })),
		},
	};
}
