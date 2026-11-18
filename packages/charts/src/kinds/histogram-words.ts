import { median } from "d3-array";
import type { Percent } from "../data/format";
import { least, most } from "../data/range";
import type { Measure, Value } from "../data/types";
import { type Words, wordsOf } from "../data/words";
import { counted, noValue, summary } from "../describe";
import type { HoverStop } from "../scene/types";
import { type Bin, countReads } from "./histogram-data";
import { type HistogramLayout, runOf } from "./histogram-layout";
import { binKey, colorOf, type HistogramAt } from "./histogram-marks";

// What a histogram says: what a pointer finds on a bin, and the summary. The summary speaks of
// the bins the highlighted range colours (their share of the values and their edges), so the
// sentence says what the picture shows. Its opening counts every value it was given; those
// that could not be drawn are then said to have had no value.

/**
 * A bin's name in a tooltip: its two edges in full, as the summary names them ("$1,200 to
 * $1,400"), or its one value when they read alike. The bins' edges are chosen so no two read
 * alike in full, so no two bins share a name. Only the names under the axis are short. The
 * words between the edges are the host's (`Words`), as every word drawn is.
 */
function titleOf(bin: Bin, text: (value: number) => string, words: Words) {
	const from = text(bin.from);
	const to = text(bin.to);
	return from === to ? from : words.histogram.range(from, to);
}

/** A stop for each bin: its range, its count, and its share of all values, keyed as its bar. */
export function stopsOf(at: HistogramAt): HoverStop[] {
	const { layout, env } = at;
	const { plot, bins } = layout;
	const count = countReads(env);
	const total = bins.reduce((sum, b) => sum + b.count, 0);
	const text = at.measure.text;
	const words = wordsOf(env);
	const label = words.histogram.count;
	return bins.map((b) => {
		const { left, right } = runOf(b, layout);
		const x = (left + right) / 2;
		const y = layout.y(b.count);
		const item = {
			key: "count",
			label,
			value: count.text(b.count),
			color: colorOf(b, at),
			x,
			y,
			aside: at.percent(b.count / Math.max(1, total)),
		};
		const band = { x: left, y: plot.y, width: right - left, height: plot.height };
		return { key: binKey(b), x, y, title: titleOf(b, text, words), band, items: [item] };
	});
}

/** "Highlighted: 400 ms to 600 ms, 12% of values", over the bins the range colours. */
function rangeSaid(
	bins: readonly Bin[],
	at: {
		range: readonly [number, number];
		lit: ReadonlySet<Bin>;
		text: (value: number) => string;
		percent: Percent;
	},
) {
	const { range, text } = at;
	const chosen = bins.filter((b) => at.lit.has(b));
	const first = chosen[0];
	const last = chosen.at(-1);
	if (first === undefined || last === undefined) {
		const [low, high] = range;
		return `Highlighted: ${text(low)} to ${text(high)}, no values`;
	}
	const total = bins.reduce((sum, b) => sum + b.count, 0);
	const share = chosen.reduce((sum, b) => sum + b.count, 0) / Math.max(1, total);
	return `Highlighted: ${text(first.from)} to ${text(last.to)}, ${at.percent(share)} of values`;
}

/**
 * Where the values lie: their median and their range; or, when they all read as one value (one
 * value, or several the measure writes alike), that value alone, as a chart over time says a
 * series of one value was that value, with no range from it to itself.
 */
function spread(
	values: readonly number[],
	at: { point: boolean; text: (value: number) => string },
) {
	const low = least(values);
	if (at.point) return [`${values.length === 1 ? "Value" : "All values"}: ${at.text(low)}`];
	return [
		`Median: ${at.text(median(values) ?? low)}`,
		`Range: ${at.text(low)} to ${at.text(most(values))}`,
	];
}

/**
 * What a histogram's words are written with: its measure, its one percent writer, and the range
 * a host asked to highlight (none when either end is not a number).
 */
export type Wording = {
	measure: Measure;
	percent: Percent;
	highlight: readonly [number, number] | undefined;
};

/** What a histogram's summary speaks of: the values given, their bins, and the bins kept in colour. */
export type Binned = {
	given: readonly Value[];
	layout: Pick<HistogramLayout, "values" | "bins" | "point">;
	lit: ReadonlySet<Bin>;
};

/**
 * What the chart shows, in words: how many values it was given and in how many bins it drew
 * them (`shown`, none when the chart is its header alone), where they lie, the highlighted
 * share, and how many had no value to draw.
 */
export function describeHistogram(data: Binned, at: Wording & { shown: number }): string {
	const { measure, percent } = at;
	const { given, lit } = data;
	const { values, bins } = data.layout;
	const text = measure.text;
	const opening = [
		`Histogram of ${measure.label}`,
		counted(given.length, "value"),
		at.shown > 0 ? counted(at.shown, "bin") : undefined,
	];
	const missing = noValue(given.length - values.length, "value");
	if (values.length === 0) return summary(opening, [missing]);
	return summary(opening, [
		...spread(values, { point: data.layout.point, text }),
		at.highlight === undefined
			? undefined
			: rangeSaid(bins, { range: at.highlight, lit, text, percent }),
		missing,
	]);
}
