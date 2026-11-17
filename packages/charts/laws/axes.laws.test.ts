import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buckets } from "../gallery/time";
import { type Grain, tableMeasure, timeTicks, valueAxis } from "../src/index";

/**
 * An axis is what every value on a chart is read against. The value axis must hold every
 * value, name round numbers evenly spaced, keep zero for lengths, and step in whole numbers
 * for counts. The time axis must name buckets in order and never let two names touch.
 */
/** Values as measures hold them: any size up to a billion, and nothing nearer zero than a billionth. */
const values = fc.array(
	fc.double({ min: -1e9, max: 1e9, noNaN: true }).map((v) => (Math.abs(v) < 1e-9 ? 0 : v)),
	{ maxLength: 30 },
);
const counts = fc.integer({ min: 2, max: 6 });
const zeros = fc.constantFrom("always" as const, "near" as const);

describe("the value axis", () => {
	it("holds every value, and its ticks are inside it, in order and evenly spaced", () => {
		fc.assert(
			fc.property(values, counts, zeros, (given, count, zero) => {
				const axis = valueAxis(given, { zero, count });
				for (const value of given) {
					expect(value).toBeGreaterThanOrEqual(axis.min);
					expect(value).toBeLessThanOrEqual(axis.max);
				}
				expect(axis.max).toBeGreaterThan(axis.min);
				expect(axis.ticks.length).toBeGreaterThanOrEqual(2);
				expect(axis.ticks.length).toBeLessThanOrEqual(count + 1);
				const steps = axis.ticks.slice(1).map((tick, i) => tick - (axis.ticks[i] ?? 0));
				const [first = 1] = steps;
				for (const step of steps)
					expect(Math.abs(step - first)).toBeLessThanOrEqual(Math.abs(first) * 1e-6);
				expect(first).toBeGreaterThan(0);
				expect(axis.ticks[0]).toBeGreaterThanOrEqual(axis.min);
				expect(axis.ticks.at(-1)).toBeLessThanOrEqual(axis.max);
			}),
		);
	});

	it("keeps zero for lengths, whatever the values", () => {
		fc.assert(
			fc.property(values, counts, (given, count) => {
				const axis = valueAxis(given, { zero: "always", count });
				expect(axis.min).toBeLessThanOrEqual(0);
				expect(axis.max).toBeGreaterThanOrEqual(0);
			}),
		);
	});

	it("names round numbers: every tick is a whole number of tenths of the step between ticks", () => {
		fc.assert(
			fc.property(values, counts, zeros, (given, count, zero) => {
				const axis = valueAxis(given, { zero, count });
				// A span a float cannot round (a billion, give or take a millionth) keeps its own ends.
				fc.pre(axis.max - axis.min >= Math.abs(axis.max) * 1e-6);
				const step = (axis.ticks[1] ?? 1) - (axis.ticks[0] ?? 0);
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
					const axis = valueAxis(given, { zero, count, whole: true });
					for (const tick of axis.ticks) expect(Number.isInteger(tick)).toBe(true);
					expect(axis.ticks.length).toBeLessThanOrEqual(count + 1);
				},
			),
		);
	});
});

const GRAINS: readonly Exclude<Grain, "hour">[] = ["day", "week", "month", "quarter", "year"];
const FONT = { size: 11 };

describe("the time axis", () => {
	it("names buckets in order, inside its room, and no two names touch", () => {
		fc.assert(
			fc.property(
				fc.constantFrom(...GRAINS),
				fc.integer({ min: 0, max: 60 }),
				fc.integer({ min: 0, max: 3000 }),
				fc.integer({ min: 120, max: 1200 }),
				(grain, count, offset, width) => {
					const start = new Date(Date.UTC(2019, 0, 1) + offset * 86_400_000)
						.toISOString()
						.slice(0, 10);
					const x = buckets(start, { grain, count });
					const center = (i: number) => (count < 2 ? width / 2 : (i / (count - 1)) * width);
					const ticks = timeTicks(x, {
						center,
						min: 0,
						max: width,
						measure: tableMeasure,
						font: FONT,
					});
					expect(ticks.length).toBeLessThanOrEqual(Math.max(1, count));
					expect(ticks.length > 0).toBe(count > 0);
					for (const [i, tick] of ticks.entries()) {
						const half = tableMeasure(tick.text, FONT) / 2;
						expect(tick.x - half).toBeGreaterThanOrEqual(-1e-6);
						expect(tick.x + half).toBeLessThanOrEqual(width + 1e-6);
						const before = ticks[i - 1];
						const clear =
							before === undefined ? -Infinity : before.x + tableMeasure(before.text, FONT) / 2;
						expect(tick.x - half).toBeGreaterThan(clear);
						expect(tick.index).toBeGreaterThan(before === undefined ? -1 : before.index);
					}
				},
			),
		);
	});
});
