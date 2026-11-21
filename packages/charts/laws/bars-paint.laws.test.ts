import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { barChart, measure, type Scene } from "../src/index";
import { anySlots, numbers, roomyEnvs } from "./arbitraries";
import { apartSlots, bars, rekeyed } from "./bars-cases";
import { offPaint } from "./bars-marks";
import { of } from "./scene";
import { palette } from "./scene-reads";

/**
 * Ranked bars wear their rows' colours by the house's one rule: a row's own colour, Other's
 * grey, its slot's place among the rows with slots (two rows a palette apart never share one),
 * else the chart's colour; grey out of focus. A host's text with no room is written short.
 */

/** A few rows, each with a value and a slot no other row has, some a palette apart (0 and 6). */
const slottedRows = fc
	.uniqueArray(fc.integer({ min: -6, max: 17 }), { minLength: 2, maxLength: 6 })
	.chain((slots) =>
		fc.tuple(
			fc.constant(slots),
			fc.array(numbers, { minLength: slots.length, maxLength: slots.length }),
		),
	)
	.map(([slots, sizes]) =>
		slots.map((slot, i) => ({ label: `Row ${String(i)}`, value: sizes[i] ?? 0, slot })),
	);

/** A host's own words for a value, wider than any picture a law draws in: a number with no room. */
const WIDE = "9".repeat(600);

/** The chart's own colour: its slot's place, the first place's when it is given none. */
const chartColour = (options: { slot?: number }) => palette(options.slot ?? 0);

/** The colours of the bars drawn, each once. */
const colours = (scene: Scene) => new Set(of(scene, "bar", "rect").map((bar) => bar.fill));

describe("a ranked bar chart's colours", () => {
	it("paints a row out of focus grey whatever colour it brings; else a row's own colour, Other's grey, its slot's place, or the chart's", () => {
		fc.assert(
			fc.property(bars, ({ rows: given, env, options }) => {
				const own = rekeyed(apartSlots(given), options);
				expect(offPaint(barChart(own.rows, own.options, env), own.rows, own.options)).toEqual([]);
			}),
		);
	});

	it("never paints two of a few rows with slots of their own the same colour, a palette apart or not", () => {
		fc.assert(
			fc.property(slottedRows, roomyEnvs, anySlots, (rows, env, slot) => {
				const scene = barChart(rows, { measure: measure("Value"), slot }, env);
				expect(colours(scene).size).toBe(of(scene, "bar", "rect").length);
			}),
		);
	});

	it("paints every row with no slot, colour or Other in the chart's colour", () => {
		fc.assert(
			fc.property(bars, ({ rows: given, env, options: { focus: _focus, ...plain } }) => {
				const rows = given.map(({ slot: _s, color: _c, other: _o, ...row }) => row);
				const scene = barChart(rows, plain, env);
				expect([...colours(scene)].filter((fill) => fill !== chartColour(plain))).toEqual([]);
			}),
		);
	});

	it("writes each number short (its measure's tick) when the host's own text has no room in any picture", () => {
		fc.assert(
			fc.property(bars, roomyEnvs, ({ rows: given, options: { focus: _focus, ...plain } }, env) => {
				const rows = given.map((row, i) => ({ ...row, key: `#${String(i)}`, text: WIDE }));
				const scene = barChart(rows, plain, env);
				const ticks = new Set(
					rows.flatMap((row) => (row.value === null ? [] : [plain.measure.tick(row.value)])),
				);
				expect(of(scene, "value", "text").filter((t) => !ticks.has(t.text))).toEqual([]);
			}),
			// Found by CI: one row of the smallest subnormal, which a scale places at zero.
			{ seed: -595_615_407 },
		);
	});
});
