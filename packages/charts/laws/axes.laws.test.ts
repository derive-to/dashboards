import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Grain, tableMeasure, timeBuckets } from "../src/index";
import { timeTicks } from "../src/scale/time-ticks";
import { spanAxis, type ValueAxis, valueAxis } from "../src/scale/value";
import { numbers } from "./arbitraries";

/**
 * An axis is what every value on a chart is read against. The value axis must hold every
 * value, name round numbers evenly spaced, keep zero for lengths, name zero where it crosses
 * it, and step in whole numbers for counts. The time axis must name buckets in order and never let two names touch.
 */
/** Values as an axis meets them: the hard values every chart is drawn from. */
const values = fc.array(numbers, { maxLength: 30 });
const counts = fc.integer({ min: 2, max: 6 });
const zeros = fc.constantFrom("always" as const, "near" as const);

/** The step from each tick to the next. */
const stepsOf = (ticks: readonly number[]) =>
	ticks.slice(1).flatMap((tick, i) => {
		const before = ticks[i];
		return before === undefined ? [] : [tick - before];
	});

/**
 * How far two steps may differ and be even: a millionth of a step, or what a float holds of
 * numbers as large as the ticks, whichever is more. Ticks a tenth apart near a billion (an axis
 * that leaves zero out) are a float's least step apart at that size.
 */
const evenWithin = (ticks: readonly number[], step: number) =>
	Math.max(Math.abs(step) * 1e-6, 4 * Number.EPSILON * Math.max(...ticks.map((t) => Math.abs(t))));

/** The step from the first tick to the second. */
function stepOf(ticks: readonly number[]): number {
	const [first] = stepsOf(ticks);
	if (first === undefined) throw new Error("An axis has two ticks at least.");
	return first;
}

/**
 * Values that leave zero out: all on one side of it, the nearest further from it than a third of
 * their span. Any span from a millionth to a billion, and any distance out, near and far.
 */
const offZero = fc
	.record({
		span: fc.double({ min: 1e-6, max: 1e9, noNaN: true }),
		out: fc.oneof(fc.double({ min: 0.34, max: 3, noNaN: true }), fc.double({ min: 3, max: 1e6 })),
		along: fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { maxLength: 20 }),
		below: fc.boolean(),
	})
	.map(({ span, out, along, below }) => {
		const low = span * out;
		const given = [low, low + span, ...along.map((share) => low + share * span)];
		return below ? given.map((v) => -v) : given;
	});

/** What a value axis does wrong with values that leave zero out. */
function zeroBroughtBack(given: readonly number[], axis: ValueAxis): string[] {
	const low = Math.min(...given);
	const high = Math.max(...given);
	const ticks = axis.ticks;
	return [
		...(axis.min <= 0 && axis.max >= 0
			? [`reaches zero: ${String(axis.min)} to ${String(axis.max)}`]
			: []),
		...(axis.max - axis.min > 2 * (high - low) * (1 + 1e-9) ? ["more than twice the span"] : []),
		...given.filter((v) => v < axis.min || v > axis.max).map((v) => `${String(v)} is off the axis`),
		...ticks
			.filter((t) => t < axis.min || t > axis.max)
			.map((t) => `tick ${String(t)} is off the axis`),
		...ticks
			.slice(1)
			.flatMap((t, i) => (t > (ticks[i] ?? t) ? [] : [`tick ${String(t)} does not rise`])),
	];
}

/** A value too near zero for a float to divide a span by: zero, to any scale. */
const flush = (value: number) => (Math.abs(value) < 2 ** -1022 ? 0 : value);

/**
 * Whether an axis is more than twice as long as its values' span, zero taken in when the rule
 * keeps it ("always") or the axis holds it (whether it may is the law of values that leave
 * zero out). A span of one value, or none, has no length to be twice: nothing to say.
 */
function overStretched(given: readonly number[], zero: "always" | "near", axis: ValueAxis) {
	const holds = zero === "always" || (axis.min <= 0 && axis.max >= 0);
	const kept = [...given.map((v) => flush(v)), ...(holds ? [0] : [])];
	const span = kept.length === 0 ? 0 : Math.max(...kept) - Math.min(...kept);
	const length = axis.max - axis.min;
	return span > 0 && length > 2 * span * (1 + 1e-9)
		? [`${String(axis.min)} to ${String(axis.max)} for a span of ${String(span)}`]
		: [];
}

/** An axis that reaches both sides of zero and names no zero: the zero line would be the one line with no number. */
const unnamedZero = (axis: ValueAxis) =>
	axis.min < 0 && axis.max > 0 && !axis.ticks.includes(0)
		? [`${String(axis.min)} to ${String(axis.max)} by ${axis.ticks.join(", ")}`]
		: [];

describe("the value axis", () => {
	it("is at most twice as long as its values' span, zero taken in when it is kept, for any values", () => {
		fc.assert(
			fc.property(values, counts, zeros, (given, count, zero) => {
				const axis = valueAxis(given, { zero, count, reads: undefined });
				expect(overStretched(given, zero, axis)).toEqual([]);
			}),
		);
	});

	it("keeps zero off an axis whose values leave it out, at most twice their span, holding them all", () => {
		fc.assert(
			fc.property(offZero, counts, (given, count) => {
				const low = Math.min(...given);
				const high = Math.max(...given);
				// Values a float cannot set apart from one another are one value, which keeps zero.
				fc.pre(high > low && Math.min(Math.abs(low), Math.abs(high)) > (high - low) / 3);
				const axis = valueAxis(given, { zero: "near", count, reads: undefined });
				expect(zeroBroughtBack(given, axis)).toEqual([]);
			}),
		);
	});

	it("holds every value, and its ticks are inside it, in order and evenly spaced", () => {
		fc.assert(
			fc.property(
				values,
				counts,
				zeros,
				fc.constantFrom(undefined, 1, 1e-8),
				(given, count, zero, unit) => {
					const axis = valueAxis(given, { zero, count, reads: undefined });
					// A value too near zero to divide by is placed as zero.
					for (const value of given.map((v) => flush(v))) {
						expect(value).toBeGreaterThanOrEqual(axis.min);
						expect(value).toBeLessThanOrEqual(axis.max);
					}
					expect(axis.max).toBeGreaterThan(axis.min);
					expect(axis.ticks.length).toBeGreaterThanOrEqual(2);
					expect(axis.ticks.length).toBeLessThanOrEqual(count + 1);
					const steps = stepsOf(axis.ticks);
					const first = stepOf(axis.ticks);
					for (const step of steps)
						expect(Math.abs(step - first)).toBeLessThanOrEqual(evenWithin(axis.ticks, first));
					expect(first).toBeGreaterThan(0);
					expect(axis.ticks[0]).toBeGreaterThanOrEqual(axis.min);
					expect(axis.ticks.at(-1)).toBeLessThanOrEqual(axis.max);

					const reads = unit === undefined ? undefined : { units: [unit] };
					const span = spanAxis(given, { zero, count, reads });
					expect(span.ticks[0]).toBeGreaterThanOrEqual(span.min);
					expect(span.ticks.at(-1)).toBeLessThanOrEqual(span.max);
					expect(stepsOf(span.ticks).every((step) => step > 0)).toBe(true);
				},
			),
			// Include the close values that sent a scatter grid line outside its plot.
			{
				examples: [
					[[15_001, 60_001], 2, "near", undefined],
					[[-999_999_999.9999975, -999_999_999.9999956], 3, "near", undefined],
					[[-1_000_000_000, -999_999_999.9999999], 3, "near", undefined],
					[[-999_999_999.9999989, -999_999_999.9999988], 4, "near", 1e-8],
				],
			},
		);
	});

	// Found by the law above: 15,001 to 60,001 with room for two ticks. Zero is just left out, so
	// round ends would bring it back, and the fewest round numbers between the values (20K, 40K,
	// 60K) need 80K on top to end on a tick: four, where three have room. Every other one of them
	// is 40K alone; every other one after the top is added is 40K and 80K.
	it("has no more ticks than asked for and one where its fewest round numbers are too many", () => {
		const axis = valueAxis([15001, 60001], { zero: "near", count: 2, reads: undefined });
		expect(axis).toEqual({ min: 15001, max: 80000, ticks: [40000, 80000] });
	});

	// Values all below zero, zero just left out: −20,000 to −5,001 with room for two ticks. One
	// step on top of −20K and −10K is zero, which the axis left out, so it ended at −5,001 above
	// its last tick. The round numbers a step of 5K names are four; the highest three end on −5K.
	it("ends at its highest tick below zero too, on the highest of its round numbers", () => {
		const axis = valueAxis([-5001, -20000], { zero: "near", count: 2, reads: undefined });
		expect(axis).toEqual({ min: -20000, max: -5000, ticks: [-15000, -10000, -5000] });
	});

	/**
	 * Law: the axis covers the data with a labelled top. Its top is a tick, so the highest line
	 * a reader can read across to has a number, and no value peaks above the last number named.
	 */
	it("ends at its highest tick, at or above every value", () => {
		fc.assert(
			fc.property(values, counts, zeros, (given, count, zero) => {
				fc.pre(given.every((v) => Number.isFinite(v)));
				const axis = valueAxis(given, { zero, count, reads: undefined });
				expect(axis.ticks.at(-1)).toBe(axis.max);
			}),
			{
				examples: [
					[[240_373_788.82057965, 240_373_788.82057977], 3, "near"],
					[[263_742_759.17187333, 263_742_759.17187357], 6, "near"],
				],
			},
		);
	});

	// Found by the law above: 28,001 to 34,001 with room for two ticks. The fewest round numbers
	// (30K, 32K, 34K) were kept without the step on top, so 34,001 peaked above the last tick.
	it("ends at its highest tick where only its fewest round numbers fit", () => {
		const axis = valueAxis([28001, 34001], { zero: "near", count: 2, reads: undefined });
		expect(axis.ticks.at(-1)).toBe(axis.max);
		expect(axis.max).toBeGreaterThanOrEqual(34001);
	});

	it("names zero wherever it reaches both sides of it, however few ticks it has room for", () => {
		fc.assert(
			fc.property(values, counts, zeros, (given, count, zero) => {
				expect(unnamedZero(valueAxis(given, { zero, count, reads: undefined }))).toEqual([]);
			}),
		);
	});

	it("keeps zero for lengths, whatever the values", () => {
		fc.assert(
			fc.property(values, counts, (given, count) => {
				const axis = valueAxis(given, { zero: "always", count, reads: undefined });
				expect(axis.min).toBeLessThanOrEqual(0);
				expect(axis.max).toBeGreaterThanOrEqual(0);
			}),
		);
	});

	it("names round numbers: every tick is a whole number of tenths of the step between ticks", () => {
		fc.assert(
			fc.property(values, counts, zeros, (given, count, zero) => {
				const axis = valueAxis(given, { zero, count, reads: undefined });
				// A span a float cannot round (a billion, give or take a millionth) keeps its own ends.
				fc.pre(axis.max - axis.min >= Math.abs(axis.max) * 1e-6);
				const step = stepOf(axis.ticks);
				const unit = 10 ** (Math.floor(Math.log10(step)) - 1);
				for (const tick of axis.ticks) {
					const steps = tick / unit;
					expect(Math.abs(steps - Math.round(steps))).toBeLessThan(
						1e-6 * Math.max(1, Math.abs(steps)),
					);
				}
			}),
		);
	});

	it("steps in whole numbers for counts, with no more ticks than asked for and one", () => {
		fc.assert(
			fc.property(
				fc.array(fc.double({ min: -50, max: 5000, noNaN: true }), { maxLength: 20 }),
				counts,
				zeros,
				(given, count, zero) => {
					const axis = valueAxis(given, { zero, count, reads: { whole: true } });
					for (const tick of axis.ticks) expect(Number.isInteger(tick)).toBe(true);
					expect(axis.ticks.length).toBeLessThanOrEqual(count + 1);
				},
			),
		);
	});

	it("steps a duration in whole numbers of the one unit it names, for any span from a second to years", () => {
		const units = [86_400, 3600, 60, 1];
		fc.assert(
			fc.property(
				fc.array(fc.double({ min: 0, max: 3e7, noNaN: true }), { minLength: 1, maxLength: 20 }),
				counts,
				zeros,
				(given, count, zero) => {
					fc.pre(Math.max(...given) - Math.min(...given) >= 10);
					const axis = valueAxis(given, { zero, count, reads: { units } });
					expect(units).toContain(axis.unit);
					const unit = axis.unit ?? 1;
					for (const tick of axis.ticks)
						expect(Math.abs(tick / unit - Math.round(tick / unit))).toBeLessThan(1e-9);
					for (const value of given) {
						expect(value).toBeGreaterThanOrEqual(axis.min);
						expect(value).toBeLessThanOrEqual(axis.max);
					}
				},
			),
		);
	});
});

const GRAINS: readonly Exclude<Grain, "hour">[] = ["day", "week", "month", "quarter", "year"];
const FONT = { size: 11 };

/** A time axis of some buckets from a day, across a width: its buckets' middles, evenly spread. */
function timeAxis(grain: Exclude<Grain, "hour">, count: number, offset: number, width: number) {
	const start = new Date(Date.UTC(2019, 0, 1) + offset * 86_400_000).toISOString().slice(0, 10);
	const x = timeBuckets(start, { grain, count });
	const center = (i: number) => (count < 2 ? width / 2 : (i / (count - 1)) * width);
	return timeTicks(x, { center, min: 0, max: width, measure: tableMeasure });
}

/** Where a tick's name starts and ends across. */
const spanOf = (tick: { x: number; text: string }) => {
	const half = tableMeasure(tick.text, FONT) / 2;
	return { left: tick.x - half, right: tick.x + half };
};

/** Every tick that is out of order, or that touches the one before it. */
const crowded = (ticks: readonly { x: number; text: string; index: number }[]) =>
	ticks.slice(1).flatMap((tick, i) => {
		const before = ticks[i];
		const clear = before !== undefined && spanOf(tick).left > spanOf(before).right;
		return clear && tick.index > before.index ? [] : [tick.text];
	});

describe("the time axis", () => {
	it("names buckets in order, inside its room, and no two names touch", () => {
		fc.assert(
			fc.property(
				fc.constantFrom(...GRAINS),
				fc.integer({ min: 0, max: 60 }),
				fc.integer({ min: 0, max: 3000 }),
				fc.integer({ min: 120, max: 1200 }),
				(grain, count, offset, width) => {
					const ticks = timeAxis(grain, count, offset, width);
					expect(ticks.length).toBeLessThanOrEqual(Math.max(1, count));
					expect(ticks.length === 0).toBe(count === 0);
					for (const tick of ticks) {
						expect(spanOf(tick).left).toBeGreaterThanOrEqual(-1e-6);
						expect(spanOf(tick).right).toBeLessThanOrEqual(width + 1e-6);
					}
					expect(crowded(ticks)).toEqual([]);
				},
			),
		);
	});
});
