import { valueAxis } from "@derive-to/dashboards-charts";
import { array, assert, constantFrom, double, property } from "fast-check";
import { describe, expect, it } from "vitest";
import { axisWidth, endRoom, yAxis } from "../src/axis";

/** What a tick's label says, as a number: "1.25K" is 1250, "2.5E-9" is 0.0000000025. */
function saidBy(label: string): number {
	const found = /^(?<digits>[\d.,E+-]+)(?<unit>[KMBT]?)$/u.exec(
		label.replaceAll("\u2212", "-"),
	)?.groups;
	const scale = { "": 1, K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[found?.["unit"] ?? ""] ?? Number.NaN;
	return Number((found?.["digits"] ?? "").replaceAll(",", "")) * scale;
}

const BARS = { zero: "always" } as const;
const RATE = { id: "m1", role: "measure" as const, label: "Rate", type: "float" as const };
const ONE_SERIES = [{ key: "a", label: "A", column: RATE, axis: "left" as const }];

/** The labels of the axis for data that reaches `max`, and each label's tick where the label does not say it. */
function axisFor(max: number) {
	const axis = yAxis(ONE_SERIES, [{ x: "x", a: max }], "en-US", BARS);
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
			// Found by a reader: data reaching 0.12 ticks by 0.025, whose last four once all read 0.1.
			{ examples: [[0.12]] },
		);
	});

	it("have the room of the longest: a duration's ticks are written whole, and short ticks keep the usual width", () => {
		const wait = { ...RATE, format: "duration" as const };
		const axis = yAxis(
			[{ key: "a", label: "A", column: wait, axis: "left" }],
			[{ x: "x", a: 100 }],
			"en-US",
			BARS,
		);
		// "1.67 min" is eight characters at about seven pixels, and twelve of room.
		expect([axis.tickFormatter(100), axisWidth(axis)]).toEqual(["1.67 min", 68]);
		expect(axisWidth(yAxis(ONE_SERIES, [{ x: "x", a: 8 }], "en-US", BARS))).toBe(56);
	});
});

describe("a value axis", () => {
	it("is the chart kit's own axis, so both kits draw the same one", () => {
		const values = array(double({ min: -1e9, max: 1e9, noNaN: true }), {
			minLength: 1,
			maxLength: 8,
		});
		assert(
			property(
				values,
				constantFrom("int", "float"),
				constantFrom("always", "near"),
				(list, type, zero) => {
					const whole = type === "int";
					const column = { ...RATE, type };
					const series = [{ key: "a", label: "A", column, axis: "left" as const }];
					const axis = yAxis(
						series,
						list.map((a) => ({ x: "x", a })),
						"en-US",
						{ zero },
					);
					const kit = valueAxis(list, { zero, reads: { whole }, count: 5 });
					expect([axis.ticks, axis.domain]).toEqual([kit.ticks, [kit.min, kit.max]]);
				},
			),
		);
	});

	it("ticks round steps from 0 past the data, counts in whole numbers", () => {
		const ticksOf = (max: number, type: "int" | "float") =>
			yAxis(
				[{ key: "a", label: "A", column: { ...RATE, type }, axis: "left" }],
				[{ x: "x", a: max }],
				"en-US",
				BARS,
			).ticks;
		expect(ticksOf(120, "int")).toEqual([0, 50, 100, 150]);
		expect(ticksOf(45_800, "float")).toEqual([0, 10_000, 20_000, 30_000, 40_000, 50_000]);
		expect(ticksOf(7, "int")).toEqual([0, 2, 4, 6, 8]);
		expect(ticksOf(3, "int")).toEqual([0, 1, 2, 3]);
	});

	it("reaches a stacked bar's total, not its tallest part", () => {
		const column = { id: "m1", role: "measure" as const, label: "Tasks", type: "int" as const };
		const series = [
			{ key: "a", label: "A", column, axis: "left" as const },
			{ key: "b", label: "B", column, axis: "left" as const },
		];
		const points = [{ x: "x", a: 40, b: 30 }];
		expect(yAxis(series, points, "en-US", { zero: "always", stacked: true }).ticks).toEqual([
			0, 20, 40, 60, 80,
		]);
		expect(yAxis(series, points, "en-US", BARS).ticks).toEqual([0, 10, 20, 30, 40]);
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
		const axis = yAxis(series, [{ x: "x", a: 6 }], "en-US", BARS);
		// "6 sec" is five characters at about seven pixels: half of it is 18 pixels.
		expect([axis.tickFormatter(6), endRoom(axis)]).toEqual(["6 sec", 18]);
		// A short tick keeps the chart's own margin.
		const count = { ...wait, type: "int" as const, format: "number" as const };
		const counts = [{ key: "a", label: "A", column: count, axis: "left" as const }];
		expect(endRoom(yAxis(counts, [{ x: "x", a: 8 }], "en-US", BARS))).toBe(8);
	});
});
