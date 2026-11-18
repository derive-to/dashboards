import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { SceneNode } from "../src/index";
import { tableMeasure } from "../src/index";
import { valueGrid } from "../src/marks/axes";
import { xGrid } from "../src/marks/x-axis";
import { placeOn, valueAxis } from "../src/scale/value";
import * as hard from "./arbitraries";
import { GAP } from "./scene-data";

/**
 * A value axis's grid is read up a plot of any height: it never writes two numbers closer than
 * the house gap between ticks, however short the plot; it writes two numbers or more, or none,
 * since one number alone gives no scale, and the lowest of them when it writes any; and it keeps
 * a hairline at every tick, written or not, so a number it leaves out still leaves its level. A
 * value axis along the bottom, of any width, writes two numbers or more, or none, too.
 */

/** Values as a chart's axis meets them: the hard values every chart is drawn from. */
const values = fc.array(hard.numbers, { maxLength: 30 });

const grids = fc.record({
	values,
	count: fc.integer({ min: 2, max: 6 }),
	zero: fc.constantFrom("always" as const, "near" as const),
	// A plot from far too short for its numbers to tall.
	height: fc.integer({ min: 1, max: 600 }),
	reads: fc.option(hard.measures, { nil: undefined }),
});

type Text = Extract<SceneNode, { kind: "text" }>;

/** Every two numbers written up the grid with less than the house gap between their boxes. */
function crowded(nodes: readonly SceneNode[]): string[] {
	const numbers = nodes.filter((n): n is Text => n.kind === "text").toSorted((a, b) => a.y - b.y);
	return numbers.slice(1).flatMap((number, i) => {
		const above = numbers[i];
		if (above === undefined) return [];
		// Each is set by its middle, so its box reaches half its size up and half down.
		const gap = number.y - above.y - (number.size + above.size) / 2;
		return gap >= GAP.ticks - 1e-9
			? []
			: [`${above.text} and ${number.text}, ${String(gap)} apart`];
	});
}

/** How many numbers a grid writes. */
const written = (nodes: readonly SceneNode[]) => nodes.filter((n) => n.kind === "text").length;

/** The height of the lowest number written, the one at the bottom; the lowest tick's when none is. */
const lowest = (nodes: readonly SceneNode[], low: number) =>
	Math.max(...nodes.flatMap((n) => (n.kind === "text" ? [n.y] : [])), low);

/** The heights the hairlines are drawn at. */
const hairlines = (nodes: readonly SceneNode[]) =>
	nodes.flatMap((n) => (n.kind === "line" && n.part === "grid" ? [n.y1] : []));

describe("a value axis's grid", () => {
	it("never writes two numbers closer than the house gap, writes two or more or none, the lowest among them, and keeps a hairline at every tick", () => {
		fc.assert(
			fc.property(grids, ({ values: given, count, zero, height, reads }) => {
				const axis = valueAxis(given, { zero, count, reads });
				const plot = { x: 60, y: 10, width: 300, height };
				const place = placeOn(axis, plot.y + height, plot.y);
				const nodes = valueGrid(axis, { plot, place, reads });
				const low = place(Math.min(...axis.ticks));
				expect(crowded(nodes)).toEqual([]);
				expect(written(nodes)).not.toBe(1);
				expect(lowest(nodes, low)).toBe(low);
				expect(hairlines(nodes)).toEqual(axis.ticks.map((tick) => place(tick)));
			}),
		);
	});
});

/** A value axis along the bottom of a plot from far too narrow for its numbers to wide, its numbers free to use a little room either side. */
const bottoms = fc.record({
	values,
	count: fc.integer({ min: 2, max: 6 }),
	zero: fc.constantFrom("always" as const, "near" as const),
	width: fc.integer({ min: 1, max: 600 }),
	room: fc.integer({ min: 0, max: 40 }),
	reads: fc.option(hard.measures, { nil: undefined }),
});

describe("a value axis along the bottom", () => {
	it("writes two numbers or more, or none", () => {
		fc.assert(
			fc.property(bottoms, ({ values: given, count, zero, width, room, reads }) => {
				const axis = valueAxis(given, { zero, count, reads });
				const plot = { x: 60, y: 10, width, height: 200 };
				const place = placeOn(axis, plot.x, plot.x + width);
				const bounds = { min: plot.x - room, max: plot.x + width + room };
				const nodes = xGrid(axis, { plot, place, reads, measure: tableMeasure, ...bounds });
				expect(written(nodes)).not.toBe(1);
			}),
		);
	});
});
