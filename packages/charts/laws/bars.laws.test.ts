import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type BarRow, barChart, keyOf, type Scene, type Value } from "../src/index";
import { numbers, roomyEnvs, settled } from "./arbitraries";
import { bars, settledRow } from "./bars-cases";
import { farNumbers, highestOff } from "./bars-marks";
import { barsOffData } from "./drawn-rows";
import { countsTheRest, numbersUneven } from "./row-bars";
import { noValueSaid, of, stopsOf, textBoxes } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";

/**
 * Ranked bars keep every law of a chart, for any rows (`bars-cases.ts`). Each bar is as long as
 * its row's value, its number beside it; Other is never highest. Their colours and their room
 * are in `bars-paint.laws.test.ts`.
 */
describe("a ranked bar chart", () => {
	sceneLaws(
		bars.map(
			({ rows: given, env, options }): Drawn => ({
				env,
				draw: () => barChart(given, options, env),
				settled: () =>
					barChart(
						given.map((row) => settledRow(row)),
						options,
						env,
					),
				some: given.some((row) => settled(row.value) !== null),
			}),
		),
	);

	/** The rows' keys in the order given, every row where it came, with only Other moved last. */
	const asGiven = (given: readonly BarRow<Value>[]) =>
		[
			...given.filter((row) => row.other !== true),
			...given.filter((row) => row.other === true),
		].map((row) => keyOf(row));

	it("in the order given, draws the first rows that fit, and counts the rest in one line", () => {
		fc.assert(
			fc.property(bars, ({ rows: given, env, options }) => {
				const scene = barChart(given, { ...options, sort: "given" }, env);
				expect(countsTheRest(scene, asGiven(given))).toBe(true);
			}),
		);
	});

	it("with room for all its rows, a few each with a value, draws every one and counts none as more", () => {
		fc.assert(
			fc.property(
				bars,
				roomyEnvs,
				fc.array(numbers, { minLength: 1, maxLength: 5 }),
				({ rows: given, options }, env, sizes) => {
					const few = sizes.map((value, i) => ({ label: `Row ${String(i)}`, ...given[i], value }));
					const scene = barChart(few, options, env);
					expect(stopsOf(scene).length).toBe(few.length);
					expect(of(scene, "more", "text")).toEqual([]);
				},
			),
		);
	});

	it("draws a row in focus whenever it draws any row", () => {
		fc.assert(
			fc.property(bars, ({ rows: given, env, focus, options }) => {
				const stops = stopsOf(barChart(given, options, env));
				const focused = given.filter((row) => focus.includes(keyOf(row))).length;
				const drawn = stops.filter((stop) => focus.includes(stop.key)).length;
				expect(drawn).toBe(Math.min(focused, stops.length));
			}),
		);
	});

	it("never writes a number on the far side of zero from its bar", () => {
		fc.assert(
			fc.property(bars, ({ rows: given, env, options }) => {
				expect(farSideOfZero(barChart(given, options, env), env.measure)).toEqual([]);
			}),
		);
	});

	it("draws each bar from zero as long as its row's value, on one scale, by the row's key", () => {
		fc.assert(
			fc.property(bars, ({ rows: given, env, options: { focus: _focus, ...plain } }) => {
				// Every row known by a key of its own, so each bar is paired with one row; none in
				// focus, so the rows drawn are the first that fit.
				const own = given.map((row, i) => ({ ...row, key: `#${String(i)}` }));
				expect(barsOffData(barChart(own, plain, env), own, plain.measure, plain.sort)).toEqual([]);
			}),
		);
	});

	it("writes a bar's number beside its end, or past the tick that stands there; never further", () => {
		fc.assert(
			fc.property(bars, ({ rows: given, env, options }) => {
				expect(farNumbers(barChart(given, options, env), env.measure)).toEqual([]);
			}),
		);
	});

	it("says how many rows given have no value", () => {
		fc.assert(
			fc.property(bars, ({ rows: given, env, options }) => {
				// The rows as given, and with one more that has none: so every run meets a count above zero.
				const more = [...given, { label: "None", value: null }];
				expect(noValueSaid(barChart(given, options, env).summary, "row")).toBe(missing(given));
				expect(noValueSaid(barChart(more, options, env).summary, "row")).toBe(missing(more));
			}),
		);
	});

	it("names as its highest the row its data owes: of two rows or more, never Other, none among equals", () => {
		fc.assert(
			fc.property(bars, ({ rows: given, env, options }) => {
				const { summary } = barChart(given, options, env);
				expect(highestOff(summary, given, options.measure)).toEqual([]);
			}),
		);
	});

	it("writes a number on every bar drawn, or on none", () => {
		fc.assert(
			fc.property(bars, ({ rows: given, env, options }) => {
				expect(numbersUneven(barChart(given, options, env))).toBe(false);
			}),
		);
	});
});

/** How many rows have no value. */
const missing = (given: readonly BarRow<Value>[]) =>
	given.filter((row) => settled(row.value) === null).length;

/** The numbers written on the other side of the zero line from where their bar ends. */
function farSideOfZero(scene: Scene, measure: Parameters<typeof textBoxes>[1]): string[] {
	const [zero] = of(scene, "zero", "line");
	if (zero === undefined) return [];
	const written = textBoxes(scene, measure).filter((text) => text.part === "value");
	return stopsOf(scene).flatMap((stop) =>
		stop.items.flatMap((item) => {
			const number = written.find(
				(text) => Math.abs((text.box.top + text.box.bottom) / 2 - stop.y) < 1,
			);
			if (number === undefined || item.x === zero.x1) return [];
			const right = item.x > zero.x1;
			const wrong = right ? number.box.left < zero.x1 - 0.5 : number.box.right > zero.x1 + 0.5;
			return wrong ? [`${number.text} of ${stop.key}`] : [];
		}),
	);
}
