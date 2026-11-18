import { bin, thresholdFreedmanDiaconis, thresholdSturges } from "d3-array";
import { scaleLinear } from "d3-scale";
import { drawable } from "../data/clean";
import { measure as measureOf } from "../data/format";
import { least, most } from "../data/range";
import type { Env, Measure, Value } from "../data/types";

/** How a value is written in full: the measure's text. */
type Text = (value: number) => string;

// How a histogram cuts its values into bins, and which bins a highlighted range takes. The edges
// are round numbers, so a bin reads as "400 to 450", never "397.2 to 448.9". How many bins comes
// from the data's own spread, held to what the width has room for (no bar is a sliver) and
// to what the measure can write apart (no two edges read alike, so no two bins share a name).
// Values that all read as one value make one bin standing at that value, from the least to the
// greatest: widening it into round edges around the value would name numbers the data does not
// have (below zero for a measure that has none, fractions for a whole one). A bin is in a range
// when it overlaps the range at all, so a narrow range inside one bin still takes that bin; the
// colour and the words both read this one rule.

/** One bin: its edges, and how many values fall in it. */
export type Bin = { from: number; to: number; count: number };

/** A bar is at least this wide: the histogram's own floor, so a bin is never a sliver. */
const THINNEST = 6;

/** The values that can be drawn: missing and non-finite values are left out. */
export const finiteOf = (values: readonly Value[]): number[] =>
	values.flatMap((v) => {
		const value = drawable(v);
		return value === null ? [] : [value];
	});

/** About how many bins the data asks for: Freedman–Diaconis, or Sturges when the middle half is flat. */
function wanted(values: readonly number[], low: number, high: number): number {
	const spread = thresholdFreedmanDiaconis(values, low, high);
	return Number.isFinite(spread) && spread > 1 ? spread : thresholdSturges(values);
}

/**
 * Whether two ends are one value: equal, or a spread too fine for a scale to divide (a few
 * units in the last place).
 */
function alike(low: number, high: number): boolean {
	const finest = Math.max(1e-300, Number.EPSILON * 1e3 * Math.max(Math.abs(low), Math.abs(high)));
	return high - low <= finest;
}

/** Whether two ends are one value as the data or the measure has them: alike, or written alike. */
const readAlike = (low: number, high: number, text: Text) =>
	alike(low, high) || text(low) === text(high);

/** Whether the bins are one bin of one value: what a histogram of values all read alike is. */
export const onePoint = (bins: readonly Bin[], text: Text) => {
	const [only] = bins;
	return bins.length === 1 && only !== undefined && readAlike(only.from, only.to, text);
};

/**
 * Whether every bin is at least a bar's least width across a width: a round step whose ends
 * cannot be rounded (a scale gives up rounding some spreads) leaves a sliver at an end.
 */
const wide = (edges: readonly number[], width: number) => {
	const span = (edges.at(-1) ?? 0) - (edges[0] ?? 0);
	return edges
		.slice(1)
		.every((edge, i) => ((edge - (edges[i] ?? edge)) / span) * width >= THINNEST);
};

/** Whether no two edges read alike: each bin's edges can be told apart in words. */
const apart = (edges: readonly number[], text: Text) =>
	new Set(edges.map((e) => text(e))).size === edges.length;

/** Whether some edges make bins the width has room for, none a sliver, each read apart. */
const fitting = (edges: readonly number[], at: { room: number; width: number; text: Text }) =>
	edges.length - 1 <= at.room && wide(edges, at.width) && apart(edges, at.text);

/**
 * The values in bins on round edges: as many as asked for (or the data asks for), no more than
 * the width has room for, and none finer than the measure writes. A round step can give nearly
 * twice the bins asked for, or edges that read alike, so fewer are asked for until the edges
 * fit and read apart. Values that read alike are one bin, from the least to the greatest.
 */
export function binsOf(
	values: readonly number[],
	at: { bins?: number; width: number; text: Text },
): Bin[] {
	if (values.length === 0) return [];
	const low = least(values);
	const high = most(values);
	const whole = [{ from: low, to: high, count: values.length }];
	if (readAlike(low, high, at.text)) return whole;
	const room = Math.max(1, Math.floor(at.width / THINNEST));
	const asked =
		at.bins !== undefined && Number.isFinite(at.bins) ? at.bins : wanted(values, low, high);
	for (let ask = Math.max(1, Math.min(room, Math.round(asked))); ask >= 1; ask--) {
		const scale = scaleLinear().domain([low, high]).nice(ask);
		const [from = low, to = high] = scale.domain();
		const thresholds = scale.ticks(ask).filter((t) => t > from && t < to);
		const edges = [Math.min(from, low), ...thresholds, Math.max(to, high)];
		// The edges are known before the values are binned: only a set that fits is binned.
		if (!fitting(edges, { room, ...at })) continue;
		return bin()
			.domain([Math.min(from, low), Math.max(to, high)])
			.thresholds(thresholds)([...values])
			.map((b) => ({ from: b.x0 ?? from, to: b.x1 ?? to, count: b.length }));
	}
	// No round step is coarse enough, or reads apart: one bin holds every value.
	return whole;
}

/** The bins' edges, each once, in order: one value's one bin (`point`) has one. */
export const edgesOf = (bins: readonly Bin[], point: boolean): number[] => {
	const [head] = bins;
	if (head === undefined) return [];
	return point ? [head.from] : [head.from, ...bins.map((b) => b.to)];
};

/**
 * Whether a bin overlaps a range, its lower end first (as `finiteRange` reads one): they share
 * more than an edge, or one is a point in the other.
 */
function overlaps(one: Bin, range: readonly [number, number], last: boolean): boolean {
	const [low, high] = range;
	if (low === high) return one.from <= low && (low < one.to || (last && low === one.to));
	if (one.from === one.to) return low <= one.from && one.from <= high;
	return one.from < high && one.to > low;
}

/** The bins a range takes; every bin when there is no range. */
export const taken = (
	bins: readonly Bin[],
	range: readonly [number, number] | undefined,
): ReadonlySet<Bin> =>
	new Set(bins.filter((b, i) => range === undefined || overlaps(b, range, i === bins.length - 1)));

/** How a count reads, on the axis and in a tooltip: whole numbers, in the reader's locale. */
export const countReads = (env: Env): Measure =>
	measureOf("", { whole: true, ...(env.locale === undefined ? {} : { locale: env.locale }) });
