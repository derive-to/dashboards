import { assert, double, property } from "fast-check";
import { describe, expect, it } from "vitest";
import { axisWidth, endRoom, niceTicks, percentTicks, yAxis } from "../src/axis";

describe("a percent axis", () => {
	it("ticks on round steps just past the data", () => {
		expect(percentTicks(0.25, 1)).toEqual([0, 0.05, 0.1, 0.15, 0.2, 0.25]);
		expect(percentTicks(0.43, 1)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5]);
		expect(percentTicks(1, 1)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
	});
	it("reaches 100% when every value is zero, in points or fractions", () => {
		expect(percentTicks(0, 1)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
		expect(percentTicks(0, 100)).toEqual([0, 20, 40, 60, 80, 100]);
	});
});

/** A step a person reads: 1, 2, 2.5 or 5 times a power of ten. */
const round = (step: number) => {
	const power = 10 ** Math.floor(Math.log10(step));
	return [1, 2, 2.5, 5].some((m) => Math.abs(step / power - m) < 1e-9);
};

/** What a tick's label says, as a number: "1.25K" is 1250, "2.5E-9" is 0.0000000025. */
function saidBy(label: string): number {
	const found = /^(?<digits>[\d.,E+-]+)(?<unit>[KMBT]?)$/u.exec(
		label.replaceAll("\u2212", "-"),
	)?.groups;
	const scale = { "": 1, K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[found?.["unit"] ?? ""] ?? Number.NaN;
	return Number((found?.["digits"] ?? "").replaceAll(",", "")) * scale;
}

const RATE = { id: "m1", role: "measure" as const, label: "Rate", type: "float" as const };
const ONE_SERIES = [{ key: "a", label: "A", column: RATE, axis: "left" as const }];

/** The labels of the axis for data that reaches `max`, and each label's tick where the label does not say it. */
function axisFor(max: number) {
	const axis = yAxis(ONE_SERIES, [{ x: "x", a: max }], "en-US");
	const ticks = axis.ticks ?? [];
	const labels = ticks.map((tick) => axis.tickFormatter(tick));
	const misread = ticks.filter(
		(tick, i) => Math.abs(saidBy(labels[i] ?? "") - tick) > 1e-9 * Math.max(1, Math.abs(tick)),
	);
	return { ticks, labels, misread };
}

describe("the labels of a value axis", () => {
	it("are each their own tick, read back, and no two alike, whatever the data reaches", () => {
		assert(
			property(double({ min: 1e-9, max: 1e9, noNaN: true }), (max) => {
				const { ticks, labels, misread } = axisFor(max);
				expect(new Set(labels).size).toBe(ticks.length);
				expect(misread).toEqual([]);
			}),
		);
	});

	it("have the room of the longest: a duration's ticks are written whole, and short ticks keep the usual width", () => {
		const wait = { ...RATE, format: "duration" as const };
		const axis = yAxis(
			[{ key: "a", label: "A", column: wait, axis: "left" }],
			[{ x: "x", a: 100 }],
			"en-US",
		);
		// "1.67 min" is eight characters at about seven pixels, and twelve of room.
		expect([axis.tickFormatter(100), axisWidth(axis)]).toEqual(["1.67 min", 68]);
		expect(axisWidth(yAxis(ONE_SERIES, [{ x: "x", a: 8 }], "en-US"))).toBe(56);
	});

	it("read 0.025, 0.05, 0.075, 0.1, 0.125 for data that reaches 0.12, where each of the last four read 0.1", () => {
		expect(axisFor(0.12).labels).toEqual(["0", "0.025", "0.05", "0.075", "0.1", "0.125"]);
	});
});

describe("a value axis", () => {
	it("ticks 0, 50, 100, 150 for the data that drew 35, 70, 105, 140", () => {
		expect(niceTicks(127, true)).toEqual([0, 50, 100, 150]);
		expect(niceTicks(280, true)).toEqual([0, 100, 200, 300]);
		expect(niceTicks(45_800, false)).toEqual([0, 10_000, 20_000, 30_000, 40_000, 50_000]);
		expect(niceTicks(3, true)).toEqual([0, 1, 2, 3]);
	});

	it("always starts at 0, reaches past the top in 1 to 5 round steps", () => {
		assert(
			property(double({ min: 0.001, max: 1e9, noNaN: true }), (max) => {
				const ticks = niceTicks(max, false);
				expect(ticks[0]).toBe(0);
				expect(ticks.at(-1)).toBeGreaterThanOrEqual(max * (1 - 1e-9));
				expect(ticks.length).toBeGreaterThanOrEqual(2);
				expect(ticks.length).toBeLessThanOrEqual(6);
				expect(round(Number(ticks[1]) - Number(ticks[0]))).toBe(true);
			}),
		);
	});

	it("counts in whole numbers only", () => {
		assert(
			property(double({ min: 1, max: 1e9, noNaN: true }), (max) => {
				const ticks = niceTicks(Math.ceil(max), true);
				expect(ticks.filter((t) => !Number.isInteger(t))).toEqual([]);
				expect(ticks.at(-1)).toBeGreaterThanOrEqual(Math.ceil(max));
			}),
		);
	});

	it("reaches a stacked bar's total, not its tallest part", () => {
		const column = { id: "m1", role: "measure" as const, label: "Tasks", type: "int" as const };
		const series = [
			{ key: "a", label: "A", column, axis: "left" as const },
			{ key: "b", label: "B", column, axis: "left" as const },
		];
		const points = [{ x: "x", a: 40, b: 30 }];
		expect(yAxis(series, points, "en-US", true).ticks).toEqual([0, 20, 40, 60, 80]);
		expect(yAxis(series, points, "en-US").ticks).toEqual([0, 10, 20, 30, 40]);
	});

	it("keeps room past its end for half of its last tick's text, so the text is not cut", () => {
		const wait = {
			id: "m1",
			role: "measure" as const,
			label: "Wait",
			type: "float" as const,
			format: "duration" as const,
		};
		const series = [{ key: "a", label: "A", column: wait, axis: "left" as const }];
		const axis = yAxis(series, [{ x: "x", a: 6 }], "en-US");
		// "6 sec" is five characters at about seven pixels: half of it is 18 pixels.
		expect([axis.tickFormatter(6), endRoom(axis, 6)]).toEqual(["6 sec", 18]);
		// A short tick keeps the chart's own margin; an axis of the kit's own ticks reads the largest value.
		const count = { ...wait, type: "int" as const, format: "number" as const };
		const counts = [{ key: "a", label: "A", column: count, axis: "left" as const }];
		expect(endRoom(yAxis(counts, [{ x: "x", a: 8 }], "en-US"), 8)).toBe(8);
		// 7,200 seconds reads "2 hr": four characters.
		expect(endRoom(yAxis(series, [{ x: "x", a: -90 }], "en-US"), 7200)).toBe(14);
	});
});
