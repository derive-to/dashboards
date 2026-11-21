import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { barChart, measure, type Scene, tableMeasure } from "../src/index";
import { flat, of } from "./scene";

// Law: a bar that is below zero is never drawn as one above it. However small the chart, every
// bar it draws carries its number, in full where there is room and short where there is not,
// and that number reads below zero exactly when the value is: a −$205 bar beside a $0.004 one
// at 160 by 100 is told apart by its sign even where both are slivers at the zero line. A chart
// with no room for any number draws no bar: it is its words alone.

const dollars = measure("Revenue", { currency: "USD" });

/** A value as some sizes of revenue: millions down to fractions of a cent, either sign. */
const value = fc.oneof(
	fc.double({ min: -2e6, max: 2e6, noNaN: true, noDefaultInfinity: true }),
	fc.constantFrom(1_487_340.03, 0.004, -205.35, -0.004, 12),
);

const rows = fc
	.array(value, { minLength: 2, maxLength: 6 })
	.map((values) =>
		values.map((v, i) => ({ key: `r${String(i)}`, label: `Row ${String(i + 1)}`, value: v })),
	);

const size = fc.record({
	width: fc.integer({ min: 100, max: 640 }),
	height: fc.integer({ min: 60, max: 320 }),
});

/** Whether a number as written reads below zero. */
const below = (text: string) => /^[-−(]|^[^\d]*[-−]/u.test(text.trim());

/** Every drawn bar whose number is missing, or reads on the wrong side of zero. */
function untold(scene: Scene, given: readonly { key: string; value: number }[]): string[] {
	const bars = of(scene, "bar", "rect");
	const values = of(scene, "value", "text");
	return bars.flatMap((bar) => {
		const row = given.find((r) => r.key === bar.key);
		if (row === undefined) return [];
		const number = values.find((v) => Math.abs(v.y - (bar.y + bar.height / 2)) < 1);
		if (number === undefined) return [`${row.key}: no number`];
		// A number that reads as zero ($0 for $0.004) has no side to read: it says it is about none.
		if (!/[1-9]/u.test(number.text)) return [];
		return below(number.text) === row.value < 0
			? []
			: [`${row.key}: ${number.text} for ${row.value}`];
	});
}

describe("law: a bar below zero is never drawn as one above it", () => {
	it("every bar drawn carries its number, read on its side of zero", () => {
		fc.assert(
			fc.property(rows, size, (given, { width, height }) => {
				const scene = barChart(
					given,
					{ measure: dollars },
					{ width, height, measure: tableMeasure },
				);
				expect(untold(scene, given)).toEqual([]);
			}),
			{ numRuns: 400 },
		);
	});

	it.each([
		[160, 100],
		[240, 120],
		[320, 160],
		[480, 180],
	])(
		"at %d by %d, tells −$205.35 from $0.004 by its number, and $0.004 is not $0",
		(width, height) => {
			const given = [
				{ key: "a", label: "a", value: 1_487_340.03 },
				{ key: "b", label: "b", value: 0.004 },
				{ key: "c", label: "c", value: -205.35 },
			];
			const scene = barChart(given, { measure: dollars }, { width, height, measure: tableMeasure });
			const numbers = of(scene, "value", "text").map((t) => t.text);
			expect(numbers.length).toBe(3);
			expect(untold(scene, given)).toEqual([]);
			expect(numbers).toContain("$0.004");
			const written = flat(scene.nodes).flatMap((n) => (n.kind === "text" ? [n.text] : []));
			expect(written.filter((t) => /^[−-]?\$0(?:\.0+)?$/u.test(t))).toEqual([]);
		},
	);
});
