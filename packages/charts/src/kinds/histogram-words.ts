import { extent, median } from "d3-array";
import type { Measure } from "../data/types";
import { tickTexts } from "../marks/axes";
import type { Bin } from "./histogram-bins";

// What a histogram says in words, and the one rule its colour and its words share: which bins a
// highlighted range takes. A bin is in the range when it overlaps the range at all, so a narrow
// range inside one bin still colours that bin; and the summary speaks of the bins coloured (their
// share of the values and their edges), so the sentence says what the picture shows.

/** The range's two ends, the lower first. */
const endsOf = (range: readonly [number, number]) =>
	range[0] <= range[1] ? range : ([range[1], range[0]] as const);

/** Whether a bin overlaps a range: they share more than an edge, or the range is a point in it. */
function overlaps(bin: Bin, range: readonly [number, number], last: boolean): boolean {
	const [low, high] = endsOf(range);
	if (low === high) return bin.from <= low && (low < bin.to || (last && low === bin.to));
	return bin.from < high && bin.to > low;
}

/** Which bins a range takes, by place; every bin when there is no range. */
export const highlighted = (bins: readonly Bin[], range: readonly [number, number] | undefined) =>
	bins.map((b, i) => range === undefined || overlaps(b, range, i === bins.length - 1));

/**
 * How a bin's edges read: the measure's short form, or its full form when the short form would
 * name two edges alike (1K, 1K for 1,000 and 1,005), by the same rule as an axis's ticks.
 */
export const edgeText = (edges: readonly number[], measure: Measure) =>
	tickTexts({ min: edges[0] ?? 0, max: edges.at(-1) ?? 1, ticks: edges }, measure);

/** "12% of values fall between 400 ms and 600 ms", over the bins the range colours. */
function rangeOf(
	bins: readonly Bin[],
	at: { range: readonly [number, number]; measure: Measure; locale?: string },
) {
	const marks = highlighted(bins, at.range);
	const taken = bins.filter((_b, i) => marks[i] === true);
	const first = taken[0];
	const last = taken.at(-1);
	const text = at.measure.text;
	const [low, high] = endsOf(at.range);
	if (first === undefined || last === undefined)
		return ` No values fall between ${text(low)} and ${text(high)}.`;
	const total = bins.reduce((sum, b) => sum + b.count, 0);
	const share = taken.reduce((sum, b) => sum + b.count, 0) / Math.max(1, total);
	const percent = new Intl.NumberFormat(at.locale, {
		style: "percent",
		maximumFractionDigits: 1,
	}).format(share);
	return ` ${percent} of values fall between ${text(first.from)} and ${text(last.to)}.`;
}

/**
 * What the chart shows, in words: how many values, their median and range, and the share in
 * the highlighted bins. The words are English for now; the words drawn come from `Words`.
 */
export function summaryOf(
	values: readonly number[],
	bins: readonly Bin[],
	at: {
		measure: Measure;
		highlight?: readonly [number, number] | undefined;
		locale?: string | undefined;
	},
): string {
	const { measure } = at;
	if (values.length === 0) return `Histogram of ${measure.label}: there is no data.`;
	const n = new Intl.NumberFormat(at.locale).format(values.length);
	const mid = median(values) ?? 0;
	// Not `Math.min(...values)`: a long list would not fit on the stack.
	const [low = 0, high = 0] = extent(values);
	const range = `from ${measure.text(low)} to ${measure.text(high)}`;
	const head = `Histogram of ${measure.label}: ${n} values, median ${measure.text(mid)}, ${range}.`;
	if (at.highlight === undefined) return head;
	const locale = at.locale === undefined ? {} : { locale: at.locale };
	return `${head}${rangeOf(bins, { range: at.highlight, measure, ...locale })}`;
}
