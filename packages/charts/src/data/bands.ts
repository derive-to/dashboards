import { bisectLeft, quantileSorted, thresholdSturges } from "d3-array";
import { niceSpan, spanTicks } from "../scale/linear";
import { measure as measureOf } from "./format";
import { least, most } from "./range";
import type { Env, Measure, Reference } from "./types";

// How a spread of values is cut into even bands along its measure: a histogram's bins, and the
// bands a density chart and a swarm's curves count each group in. One rule, so a curve and a
// bar say the same of the same values. The edges are round numbers, so a band reads as "400 to
// 450", never "397.2 to 448.9". How many bands comes from the data's own spread, held to what
// the width has room for (no band is a sliver) and to what the measure can write apart (no two
// edges read alike, so no two bands share a name). Values that all read as one value make one
// band standing at that value, from the least to the greatest: widening it into round edges
// around the value would name numbers the data does not have (below zero for a measure that
// has none, fractions for a whole one). Several groups share bands by making them from all
// their values together, and each is then counted in them on its own.

/**
 * Fewer values than this make no curve: a share of a few values in a band is one or two of
 * them, and a line through such shares draws bumps the data does not have.
 */
export const FEWEST = 30;

/** One band: its two edges. A value is in the band from its lower edge up to its upper, which only the last band holds. */
export type Band = { from: number; to: number };

/** How a value is written in full: the measure's text. */
type Text = (value: number) => string;

/** A band is at least this wide across: the mark that stands on it (a bar, a stretch of a curve) is never a sliver. */
const THINNEST = 6;

// What does not change with the width (the values sorted) is worked out once a list of values:
// a chart drawn again for a new size (a resize) cuts them into bands again, and does not sort
// them again.
const SORTED = new WeakMap<readonly number[], Sorted>();

/**
 * Values to cut into bands, sorted once: the least and the greatest as the data has them (so a
 * -0 stays the -0 the data wrote), and every value in ascending order, which both the spread
 * and every band's count are read from without another copy.
 */
export type Sorted = { low: number; high: number; sorted: Float64Array };

/** Values ready to cut into bands. */
export function sortedOf(values: readonly number[]): Sorted {
	const known = SORTED.get(values);
	if (known !== undefined) return known;
	const sorted = {
		low: least(values),
		high: most(values),
		// oxlint-disable-next-line unicorn/no-array-sort -- sorts its own fresh copy in place: one copy, not two
		sorted: Float64Array.from(values).sort(),
	};
	SORTED.set(values, sorted);
	return sorted;
}

/**
 * d3-array reads any array-like at run time; its types ask for an Array. A typed array is read
 * in place, so the values are not copied a second time to satisfy the type.
 */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- read-only, indexed like an Array
const asArray = (sorted: Float64Array) => sorted as unknown as readonly number[] as number[];

/** The values' median, read off their one sorted copy (`sortedOf`), never sorted again. */
export const medianOf = (values: readonly number[]): number | undefined =>
	quantileSorted(asArray(sortedOf(values).sorted), 0.5);

/**
 * About how many bands the data asks for: Freedman–Diaconis (D3's `thresholdFreedmanDiaconis`,
 * read off the sorted values), or Sturges when the middle half is flat.
 */
function wanted({ low, high, sorted }: Sorted): number {
	const values = asArray(sorted);
	const iqr = (quantileSorted(values, 0.75) ?? 0) - (quantileSorted(values, 0.25) ?? 0);
	const n = sorted.length;
	const spread = n > 0 && iqr !== 0 ? Math.ceil((high - low) / (2 * iqr * n ** (-1 / 3))) : 1;
	return Number.isFinite(spread) && spread > 1 ? spread : thresholdSturges(sorted);
}

/**
 * How much wider than a histogram's bars the bands of a curve are, for a count of values. A
 * line from one band's middle to the next draws every band's chance wobble as a bump, so it
 * asks for steadier bands than bars do: by Scott's rule for a frequency polygon, wider by about
 * 0.8 n^(2/15) (a quarter wider for thirty values, twice as wide for a thousand).
 */
const steadier = (count: number) => Math.max(1, 0.8 * count ** (2 / 15));

/**
 * How wide a band a curve through some values asks for: the width a histogram of them asks for
 * (`wanted`), made steadier. Nothing to ask for values that are all one value.
 */
const curveStep = (values: Sorted) =>
	((values.high - values.low) / wanted(values)) * steadier(values.sorted.length);

/**
 * About how many bands a curve asks for across all the values, where each of some groups is
 * drawn as a curve of its own on bands they share: as many as the widest band any group asks
 * for goes into the whole spread. A group of few values spread wide asks for the widest, and no
 * group's curve is then cut finer than its own values carry. None when no group asks.
 */
export function curveCount(all: Sorted, groups: readonly Sorted[]): number | undefined {
	const steps = groups.map((group) => curveStep(group)).filter((step) => step > 0);
	if (steps.length === 0) return undefined;
	const count = Math.ceil((all.high - all.low) / most(steps));
	return Number.isFinite(count) ? count : undefined;
}

/** A spread too fine for D3 to split reliably into round bands can still have distinct labels. */
function tooCloseToSplit(low: number, high: number): boolean {
	const finest = Math.max(1e-300, Number.EPSILON * 1e3 * Math.max(Math.abs(low), Math.abs(high)));
	return high - low <= finest;
}

/** Whether both ends represent the same reading in the measure's own words. */
const readAlike = (low: number, high: number, text: Text) =>
	low === high || text(low) === text(high);

/** Whether the bands are one band of one value: what values that all read alike are cut into. */
export const onePoint = (bands: readonly Band[], text: Text) => {
	const [only] = bands;
	return bands.length === 1 && only !== undefined && readAlike(only.from, only.to, text);
};

/**
 * What bands are made for: the width they are drawn across, how an edge is written, whether the
 * values are whole things, the values past the bands that the same width reaches, and about how
 * many bands are asked for (from the data's spread when left out).
 */
export type Banding = {
	width: number;
	text: Text;
	whole?: boolean | undefined;
	reach?: readonly number[];
	count?: number | undefined;
};

/**
 * Whether every band is at least the least width across a width: a round step whose ends
 * cannot be rounded (a scale gives up rounding some spreads) leaves a sliver at an end. The
 * width is shared with every value the run across reaches (`reach`: a level marked past the
 * bands), so bands beside a far level are held to the part of the width they are left.
 */
const wide = (edges: readonly number[], at: Pick<Banding, "width" | "reach">) => {
	const ends = [edges[0] ?? 0, edges.at(-1) ?? 0, ...(at.reach ?? [])];
	const span = most(ends) - least(ends);
	return edges
		.slice(1)
		.every((edge, i) => ((edge - (edges[i] ?? edge)) / span) * at.width >= THINNEST);
};

/** Whether no two edges read alike: each band's edges can be told apart in words. */
const apart = (edges: readonly number[], text: Text) =>
	new Set(edges.map((e) => text(e))).size === edges.length;

/**
 * Whether some edges make bands the width has room for, none a sliver, each read apart; and, for
 * a measure of whole things, every edge a whole number: no band of seats runs from 1 to 1.2, so
 * none is narrower than one.
 */
const fitting = (edges: readonly number[], at: Banding & { room: number }) =>
	edges.length - 1 <= at.room &&
	wide(edges, at) &&
	apart(edges, at.text) &&
	(at.whole !== true || edges.every((edge) => Number.isInteger(edge)));

/** The bands between some edges, in order. */
const between = (edges: readonly number[]): Band[] =>
	edges.slice(1).map((to, i) => ({ from: edges[i] ?? to, to }));

/**
 * The bands some values are cut into, on round edges: as many as asked for (or the data asks
 * for), no more than the width has room for, none finer than the measure writes, and none on a
 * fraction of a whole thing. A round step can give nearly twice the bands asked for, or edges
 * that read alike, so fewer are asked for until the edges fit and read apart. Values that read
 * alike are one band, from the least to the greatest. None for no values.
 */
export function bandsOf(values: Sorted, at: Banding): Band[] {
	const { low, high, sorted } = values;
	if (sorted.length === 0) return [];
	const whole = [{ from: low, to: high }];
	if (tooCloseToSplit(low, high) || readAlike(low, high, at.text)) return whole;
	const room = Math.max(1, Math.floor(at.width / THINNEST));
	const asked = at.count !== undefined && Number.isFinite(at.count) ? at.count : wanted(values);
	for (let ask = Math.max(1, Math.min(room, Math.round(asked))); ask >= 1; ask--) {
		const [from, to] = niceSpan(low, high, ask);
		const thresholds = spanTicks(from, to, ask).filter((t) => t > from && t < to);
		const edges = [Math.min(from, low), ...thresholds, Math.max(to, high)];
		if (fitting(edges, { room, ...at })) return between(edges);
	}
	// No round step is coarse enough, or reads apart: one band holds every value.
	return whole;
}

/**
 * How many of some values each band holds, as D3's `bin` counts with these bands' edges: a value
 * goes in the band after the last edge at or below it, so a value under the first band is the
 * first's and one over the last is the last's. Read off the sorted values by where each edge
 * falls, so no band holds an array of its values. The values need not be the ones the bands were
 * made from: one group of several is counted in the bands all of them share.
 */
export function countsIn(values: Sorted, bands: readonly Band[]): number[] {
	if (bands.length === 0) return [];
	const { sorted } = values;
	const at = bands.slice(1).map((band) => bisectLeft(sorted, band.from));
	const starts = [0, ...at];
	const ends = [...at, sorted.length];
	return starts.map((start, i) => (ends[i] ?? start) - start);
}

/**
 * Each band's share of some values: its count over the count of them all, so the shares of any
 * values sum to one, and groups of different sizes compare by shape. No values have no share.
 */
export function sharesIn(values: Sorted, bands: readonly Band[]): number[] {
	const total = values.sorted.length;
	return countsIn(values, bands).map((count) => (total === 0 ? 0 : count / total));
}

/** The bands' edges, each once, in order: one value's one band (`point`) has one. */
export const edgesOf = (bands: readonly Band[], point: boolean): number[] => {
	const [head] = bands;
	if (head === undefined) return [];
	return point ? [head.from] : [head.from, ...bands.map((b) => b.to)];
};

/** The levels a host marks that are numbers: the run across reaches each, as any axis reaches its levels. */
export const levelsOf = (references: readonly Reference[] | undefined) =>
	(references ?? []).map((r) => r.value).filter((v) => Number.isFinite(v));

/**
 * The run of values across the plot: from the first edge to the last, and out to any level
 * marked past them, so a goal the values fall short of is drawn where it stands. One value's
 * band is set in the middle, the run a step either side of it: a step that reaches the furthest
 * level.
 */
export function spanAcross(
	bands: readonly Band[],
	at: { point: boolean; levels: readonly number[] },
) {
	const edges = edgesOf(bands, at.point);
	const min = edges[0] ?? 0;
	const max = edges.at(-1) ?? 1;
	if (!at.point) return { min: least([min, ...at.levels]), max: most([max, ...at.levels]) };
	const step = most([1, Math.abs(min), ...at.levels.map((level) => Math.abs(level - min))]);
	// The furthest level stands at the run's end, and a step added and taken away in floats can
	// fall a hair short of it: the run is held to reach every level, as it says it does.
	return { min: least([min - step, ...at.levels]), max: most([max + step, ...at.levels]) };
}

/** How a count reads, on an axis, in a legend and in a tooltip: whole numbers, in the reader's locale. */
export const countReads = (env: Pick<Env, "locale">): Measure =>
	measureOf("", { whole: true, ...(env.locale === undefined ? {} : { locale: env.locale }) });
