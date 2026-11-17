import { tickStep } from "d3-array";
import { scaleLinear } from "d3-scale";

// The value axis: where it starts and ends, and the round numbers it names. Bars and areas
// always start at zero, since their length is the value. A line may leave zero out when its
// values sit far above it, and keeps it when they sit near.

export type ValueAxis = { min: number; max: number; ticks: readonly number[] };

export type AxisRule = {
	/** `always` for lengths (bars, areas); `near` for positions (lines, dots). */
	zero: "always" | "near";
	/** Counts step in whole numbers: no 2.5 tasks. */
	whole?: boolean;
	/** About how many ticks the plot has room for. */
	count: number;
};

/** A plot this tall has room for about this many ticks: one every 44 pixels, from 2 to 6. */
export const tickCount = (height: number) => Math.max(2, Math.min(6, Math.floor(height / 44)));

/** A value's place along a pixel range. */
export type Place = (value: number) => number;

/** The axis for some values: its ends on round numbers past the data, and its ticks. */
export function valueAxis(values: readonly number[], rule: AxisRule): ValueAxis {
	const [low, high] = spanOf(values, rule.zero);
	if (rule.whole === true && tickStep(low, high, rule.count) < 1)
		return wholeAxis(low, high, rule.count);
	return roundAxis(low, high, rule.count);
}

/**
 * The axis on round numbers with no more ticks than the plot has room for. D3 picks the round
 * step nearest the count asked for, which can be nearly twice as many; so fewer are asked for
 * until what comes back fits. When even one step is too many, the axis is its two round ends.
 */
function roundAxis(low: number, high: number, count: number): ValueAxis {
	for (let ask = count; ask >= 1; ask--) {
		const scale = scaleLinear().domain([low, high]).nice(ask);
		const [from = low, to = high] = scale.domain();
		// Rounding the ends never lets a value fall off the axis.
		const min = Math.min(from, low);
		const max = Math.max(to, high);
		const ticks = scale.ticks(ask);
		if (ticks.length >= 2 && ticks.length <= count + 1) return { min, max, ticks };
	}
	return roundEnds(low, high);
}

/** An axis of two ticks, its ends on the round step that holds the span: 0 and 5K for 4,870. */
function roundEnds(low: number, high: number): ValueAxis {
	const span = high - low;
	const power = 10 ** Math.floor(Math.log10(span));
	const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= span) ?? span;
	const min = Math.floor(low / step) * step;
	const max = Math.ceil(high / step) * step;
	// A span too small for the float to round keeps its own ends.
	return max > min && min <= low && max >= high
		? { min, max, ticks: [min, max] }
		: { min: low, max: high, ticks: [low, high] };
}

/** An axis of whole numbers, one apart or as far apart as the count needs. */
function wholeAxis(low: number, high: number, count: number): ValueAxis {
	const min = Math.floor(low);
	const top = Math.max(min + 1, Math.ceil(high));
	const step = Math.max(1, Math.ceil((top - min) / count));
	const steps = Math.ceil((top - min) / step);
	return {
		min,
		max: min + steps * step,
		ticks: Array.from({ length: steps + 1 }, (_v, i) => min + i * step),
	};
}

/** A third of the data's range: values nearer zero than this keep zero on the axis. */
const NEAR = 1 / 3;

/** Whether zero stays on the axis: always for lengths, and for positions when the values sit near it. */
function keepsZero(low: number, high: number, zero: AxisRule["zero"]): boolean {
	if (zero === "always") return true;
	const room = (high - low) * NEAR;
	return (low >= 0 && low <= room) || (high <= 0 && -high <= room);
}

/** The values' span, with zero taken in when the rule says so; a flat or empty span is opened. */
function spanOf(values: readonly number[], zero: AxisRule["zero"]): [number, number] {
	const finite = values.filter((v) => Number.isFinite(v));
	if (finite.length === 0) return [0, 1];
	// Not `Math.min(...finite)`: a long list would not fit on the stack.
	const low = finite.reduce((least, v) => Math.min(least, v), Number.POSITIVE_INFINITY);
	const high = finite.reduce((most, v) => Math.max(most, v), Number.NEGATIVE_INFINITY);
	const keep = keepsZero(low, high, zero);
	const from = keep ? Math.min(0, low) : low;
	const to = keep ? Math.max(0, high) : high;
	if (from !== to) return [from, to];
	// One value, or all the same: zero to it, or one around zero.
	if (from === 0) return [0, 1];
	return from > 0 ? [0, from] : [from, 0];
}

/** Places values along a pixel range: `from` is where the axis's `min` sits. */
export function placeOn(axis: ValueAxis, from: number, to: number): Place {
	const scale = scaleLinear().domain([axis.min, axis.max]).range([from, to]);
	return (value) => scale(value);
}
