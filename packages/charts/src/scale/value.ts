import { tickStep } from "d3-array";
import { fractionAlong, least, most } from "../data/range";
import type { Reads } from "../data/types";
import { niceSpan, spanTicks } from "./linear";

// The value axis: where it starts and ends, and the round numbers it names. Bars and areas
// always start at zero, since their length is the value. A line may leave zero out when its
// values sit far above it, and keeps it when they sit near.

export type ValueAxis = {
	min: number;
	max: number;
	ticks: readonly number[];
	/** For a measure counted in several units (a duration): the one the ticks step in, and are written in. */
	unit?: number;
};

export type AxisRule = {
	/** `always` for lengths (bars, areas); `near` for positions (lines, dots). */
	zero: "always" | "near";
	/**
	 * How the axis's measure reads: counts step in whole numbers (no 2.5 tasks), and a measure
	 * counted in several units in whole numbers of one of them.
	 */
	reads: Pick<Reads, "whole" | "units"> | undefined;
	/** About how many ticks the plot has room for. */
	count: number;
};

/** A plot this tall has room for about this many ticks: one every 44 pixels, from 2 to 6. */
export const tickCount = (height: number) => Math.max(2, Math.min(6, Math.floor(height / 44)));

/** An axis this long along the bottom has room for about this many: one every 90 pixels, from 2 to 8. */
export const ticksAcross = (width: number) => Math.max(2, Math.min(8, Math.floor(width / 90)));

/** A value's place along a pixel range. */
export type Place = (value: number) => number;

/** The axis for some values: its ends on round numbers past the data, and its ticks. */
export function valueAxis(values: readonly number[], rule: AxisRule): ValueAxis {
	const [low, high] = spanOf(values, rule.zero);
	if (!Number.isFinite(high - low)) return { min: low, max: high, ticks: [low, 0, high] };
	const inUnit = unitAxis(low, high, rule);
	if (inUnit !== undefined) return inUnit;
	if (rule.reads?.whole === true && tickStep(low, high, rule.count) < 1)
		return wholeAxis(low, high, rule.count);
	return roundAxis(low, high, rule.count);
}

/**
 * The round numbers between two ends: none where the span is too small for a float to step.
 * D3 has no step for such a span and throws rather than name a number, so it is not asked: the
 * axis then keeps its values' own ends.
 */
function stepped(from: number, to: number, count: number): readonly number[] {
	if (!(tickStep(from, to, count) > 0)) return [];
	return ticksIn(spanTicks(from, to, count), from, to);
}

/** Reject a step too small to separate its ticks, and keep only ticks inside the span. */
const ticksIn = (ticks: readonly number[], low: number, high: number) =>
	ticks.every((tick, i) => tick > (ticks[i - 1] ?? Number.NEGATIVE_INFINITY))
		? ticks.filter((tick) => tick >= low && tick <= high)
		: [];

/**
 * For a measure counted in several units (a duration), the axis in the largest unit whose
 * round steps are whole: 0 to 14 days by 2, where in seconds it stepped by 200,000 and read
 * 2.31, 4.63, 6.94 days. None when even the smallest unit would step in fractions.
 */
function unitAxis(low: number, high: number, rule: AxisRule): ValueAxis | undefined {
	const unit = rule.reads?.units?.find(
		(size) => tickStep(low / size, high / size, rule.count) >= 1,
	);
	if (unit === undefined) return undefined;
	const counted = roundAxis(low / unit, high / unit, rule.count);
	const min = Math.min(low, counted.min * unit);
	const max = Math.max(high, counted.max * unit);
	const ticks = ticksIn(
		counted.ticks.map((tick) => tick * unit),
		min,
		max,
	);
	return ticks.length >= 2 && ticks.at(-1) === max ? { min, max, ticks, unit } : undefined;
}

/** Whether a span has zero in it: the rule kept it, or the values lie on both sides. */
const holdsZero = (low: number, high: number) => low <= 0 && high >= 0;

/**
 * Whether rounded ends stretch a span too far: to more than twice its length, which would
 * flatten the values into half the plot; or, for a span that left zero out, back to zero or
 * across it, which would undo the rule that left it out.
 */
const stretched = (ends: { min: number; max: number }, low: number, high: number) =>
	ends.max - ends.min > 2 * (high - low) ||
	(!holdsZero(low, high) && holdsZero(ends.min, ends.max));

/**
 * The axis on round numbers with no more ticks than the plot has room for. D3 picks the round
 * step nearest the count asked for, which can be nearly twice as many; so fewer are asked for
 * until what comes back fits. When even one step is too many, the axis is its two round ends;
 * when round ends would stretch the span too far, it keeps the values' own ends.
 */
function roundAxis(low: number, high: number, count: number): ValueAxis {
	for (let ask = count; ask >= 1; ask--) {
		const [from, to] = niceSpan(low, high, ask);
		// Rounding the ends never lets a value fall off the axis, and the top is a tick.
		const ticks = toppedOff(stepped(from, to, ask), Math.max(to, high));
		const ends = { min: Math.min(from, low), max: Math.max(to, high, ticks.at(-1) ?? high) };
		const fits = ticks.length >= 2 && ticks.length <= count + 1 && ticks.at(-1) === ends.max;
		if (
			fits &&
			Number.isFinite(ends.min) &&
			Number.isFinite(ends.max) &&
			!stretched(ends, low, high)
		)
			return { ...ends, ticks };
	}
	const ends = roundEnds(low, high);
	return stretched(ends, low, high) ? ownEnds(low, high, count) : ends;
}

/** How many more ticks than the plot has room to write an axis on its values' own ends may ask for. */
const SPARE = 3;

/**
 * Round ticks with one more step on top where the last falls short of the highest value: the
 * axis then ends on a number, so no value peaks above the last line a reader can read across to.
 * One step more is less than the span the ticks lie in, so the axis is not stretched past twice it.
 */
function toppedOff(ticks: readonly number[], high: number): readonly number[] {
	const [a, b] = ticks;
	const last = ticks.at(-1);
	if (a === undefined || b === undefined || last === undefined || last >= high) return ticks;
	const step = b - a;
	const next = last + step;
	const rounded = Number(next.toPrecision(12));
	// Removing decimal noise may erase most of a tick step on a narrow span far from zero.
	const top = Math.abs(rounded - next) <= step * 1e-6 ? rounded : next;
	return top >= high && Number.isFinite(top) ? [...ticks, top] : ticks;
}

/**
 * An axis that ends where its values do at its foot and on a round number at its top, naming
 * the round numbers between: for a plot too
 * short for round ends that would not stretch the span. It takes the fewest round numbers that
 * are at least two and fit the plot; only where none fits, the fewest, though that be more than
 * the plot has room to write: where numbers are written, one with no room is left out and its
 * hairline stays.
 */
function ownEnds(low: number, high: number, count: number): ValueAxis {
	let first: ValueAxis | undefined;
	for (let ask = 1; ask <= count + SPARE; ask++) {
		const ticks = stepped(low, high, ask);
		if (ticks.length < 2) continue;
		// Every other tick is tried before and after the top is added: 20K to 60K topped to 80K
		// and then halved is 40K and 80K, where halved first it was 40K alone. Where they are
		// still too many, the highest of them: the axis's foot is its values' own end, which no
		// tick has to stand on, and a top below zero cannot be reached by a wider step.
		const all = toppedOff(ticks, high);
		const topped = [
			all,
			toppedOff(everyOther(ticks), high),
			toppedOff(everyOther(all), high),
			all.slice(-(count + 1)),
		];
		const keeps = (some: readonly number[]) => {
			const top = some.at(-1);
			if (top === undefined || top < high) return false;
			// Topped off, an axis that left zero out does not reach back to it.
			const zeroBack = !holdsZero(low, high) && holdsZero(low, top);
			return some.length >= 2 && !zeroBack && !stretched({ min: low, max: top }, low, high);
		};
		// The fewest round numbers, topped off where that keeps the span, so the axis ends on a tick.
		const top = topped[0] ?? ticks;
		if (first === undefined && keeps(top))
			first = { min: low, max: Math.max(high, top.at(-1) ?? high), ticks: top };
		const fit = topped.find((some) => keeps(some) && some.length <= count + 1);
		if (fit !== undefined) return { min: low, max: Math.max(high, fit.at(-1) ?? high), ticks: fit };
	}
	if (first !== undefined) return first;
	// A span too small for the float to round keeps its own ends.
	return { min: low, max: high, ticks: [low, high] };
}

/**
 * An axis that runs from its values' lowest to their highest (from zero, or to it, when the
 * rule keeps it), never further, with the round numbers inside it named: for dots placed along
 * it, whose spread is the picture, so no stretch of it past them is left empty. Its numbers are
 * the finest round step that fits the room, every other one of a finer step where that alone
 * fits; for a measure counted in several units, in the largest whose steps are whole, and for
 * counts, whole. A span with no round number twice in it names its own ends.
 */
export function spanAxis(values: readonly number[], rule: AxisRule): ValueAxis {
	const [low, high] = spanOf(values, rule.zero);
	if (!Number.isFinite(high - low)) return { min: low, max: high, ticks: [low, 0, high] };
	const unit = rule.reads?.units?.find(
		(size) => tickStep(low / size, high / size, rule.count) >= 1,
	);
	const whole = unit !== undefined || rule.reads?.whole === true;
	const ticks = insideTicks(low, high, { count: rule.count, whole, size: unit ?? 1 });
	return {
		min: low,
		max: high,
		ticks: ticks ?? [low, high],
		...(unit === undefined ? {} : { unit }),
	};
}

/**
 * The round numbers inside a span that fit the room, the finest step first: every step's own,
 * then every other one of each. Counts step in whole numbers. None when no step puts two in it.
 */
function insideTicks(
	low: number,
	high: number,
	at: { count: number; whole: boolean; size: number },
): readonly number[] | undefined {
	const { count, size, whole } = at;
	const asks = Array.from({ length: count + SPARE }, (_v, i) => count + SPARE - i);
	const scales = asks.map((ask) => stepped(low / size, high / size, ask));
	for (const scale of [...scales, ...scales.map((ticks) => everyOther(ticks))]) {
		if (whole && !scale.every((tick) => Number.isInteger(tick))) continue;
		const ticks =
			size === 1
				? scale
				: ticksIn(
						scale.map((tick) => tick * size),
						low,
						high,
					);
		if (ticks.length >= 2 && ticks.length <= count + 1) return ticks;
	}
	return undefined;
}

/** Round ticks twice as far apart: those on a whole number of the wider step, zero among them. */
function everyOther(ticks: readonly number[]): readonly number[] {
	const [a, b] = ticks;
	if (a === undefined || b === undefined) return ticks;
	const wide = 2 * (b - a);
	return ticks.filter((t) => Math.abs(t / wide - Math.round(t / wide)) < 1e-9);
}

/**
 * An axis whose ticks are its two ends, on the round step that holds the span: 0 and 5K for
 * 4,870. Where the span crosses zero, zero is a tick too: the zero line is the one line a chart
 * always draws, so it is never the one line with no number.
 */
function roundEnds(low: number, high: number): ValueAxis {
	const span = high - low;
	const power = 10 ** Math.floor(Math.log10(span));
	const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= span) ?? span;
	const min = Math.floor(low / step) * step;
	const max = Math.ceil(high / step) * step;
	// A span too small for the float to round keeps its own ends.
	if (!Number.isFinite(min) || !Number.isFinite(max) || !(max > min && min <= low && max >= high))
		return { min: low, max: high, ticks: [low, high] };
	return { min, max, ticks: min < 0 && max > 0 ? [min, 0, max] : [min, max] };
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

const TINY = 2 ** -1022;

/** A value as a scale places it: one nearer zero than the smallest normal number is zero, since no scale can divide such a span. */
export const placeable = (value: number) => (Math.abs(value) < TINY ? 0 : value);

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
	const finite = values.filter((v) => Number.isFinite(v)).map((v) => placeable(v));
	if (finite.length === 0) return [0, 1];
	const low = least(finite);
	const high = most(finite);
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
	const fraction = fractionAlong(axis.min, axis.max);
	return (value) => from + fraction(value) * (to - from);
}

/**
 * Places lengths between two pixels, zero always among them and no room wasted on round ends:
 * for bars that carry their own numbers and have no axis to read across to.
 */
export function lengthsOn(values: readonly number[], from: number, to: number): Place {
	const kept = values.map((v) => placeable(v));
	const low = least(kept, 0);
	const fraction = fractionAlong(low, most(kept, 0));
	return (value) => from + fraction(placeable(value)) * (to - from);
}
