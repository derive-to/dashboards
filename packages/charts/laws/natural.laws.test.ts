import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { type Env, gridChart, type Scene } from "../src/index";
import { LINE, SPACE } from "../src/theme";
import { numbers } from "./arbitraries";
import { KINDS, sized } from "./every-kind";
import { revenue } from "./every-kind-cases";
import { texts } from "./scene";

/**
 * A chart of rows lying down says how tall it would be with every row at its fullest height and
 * none left out (`natural`), so a tile can be as tall as its chart asks instead of cutting rows
 * or leaving room under them; so does a parts bar, with every label and every row under it. The
 * laws, for any values:
 *
 * - the height it asks for does not depend on the height it was given;
 * - drawn at that height, it leaves no row out, and asks for the same height again; it cuts
 *   nothing for want of room, so the lines under it say what they say at any greater height (a
 *   parts bar or a stack names what has no length in a whole at every height, never a row it had
 *   no room for);
 * - given more than it asks for, its rows grow no further: the plot is as tall as at its own;
 * - a chart that fills whatever height it is given (over time, a stat, dots, bins) asks for none;
 * - asked only how tall it would be (`Env.sizing`), it says the same height as when it is laid
 *   out with room for its rows and their marks, and none when it has nothing to draw: a box
 *   sized by that answer is the box its picture then asks for. It is asked before its width is
 *   known, so it cannot say that a width has no room: a chart too narrow to draw a row, or one
 *   whose numbers leave its marks none, is asked for its rows' height and then asks for none.
 */
const ROWS = ["ranked bars", "dumbbell", "funnel", "waterfall", "grid", "stack", "slope"] as const;
/** Every chart that asks for a height: the rows lying down, a parts bar, and a ring with its names. */
const ASKS = [...ROWS, "parts", "chord", "loom"] as const;
// Small multiples ask for the height of a panel for every series: `multiples-natural.laws` holds that.
const FILLS = [
	"line",
	"column",
	"area",
	"stat",
	"course",
	"scatter",
	"histogram",
	"treemap",
	"flow",
	"swarm",
	"calendar",
	"density",
	"progress",
] as const;

/** How much taller than it asks a chart is drawn to see what it says with room to spare. */
const TALLER = 2000;

/** A width with room for names, marks and numbers, so a row chart draws its rows. */
const widths = fc.integer({ min: 360, max: 1400 });
const heights = fc.integer({ min: 60, max: 900 });
const values = fc.array(numbers, { minLength: 1, maxLength: 40 });

const drawOf = (kind: string) => {
	const found = KINDS[kind];
	if (found === undefined) throw new Error(`no kind ${kind}`);
	return (given: readonly number[], width: number, height: number): Scene =>
		found.from(given, revenue, sized(width, height));
};

describe("a chart of rows says the height its rows ask for", () => {
	it.each(ASKS)("%s: whatever height it is given", (kind) => {
		const draw = drawOf(kind);
		fc.assert(
			fc.property(values, widths, heights, heights, (given, width, a, b) => {
				// A chart with no room for a row is its header alone, and asks for nothing.
				const asked = [draw(given, width, a).natural, draw(given, width, b).natural];
				expect(new Set(asked.filter((height) => height !== undefined)).size).toBeLessThan(2);
			}),
			// Found by a fresh seed: at 141 only the first row fits, which has no total, and a stack
			// once drew an axis for it and asked for the axis's room; with every row it asked less.
			{ examples: [[[-5e-324, -5e-324, 100, 0], 360, 141, 158]] },
		);
	});

	it.each(ROWS)("%s: at that height no row is left out, and it asks for the same", (kind) => {
		const draw = drawOf(kind);
		fc.assert(
			fc.property(values, widths, (given, width) => {
				const asked = draw(given, width, 320).natural;
				fc.pre(asked !== undefined);
				const at = draw(given, width, asked);
				expect(at.left).toBeUndefined();
				expect(at.natural).toBe(asked);
			}),
		);
	});

	it.each(ASKS)(
		"%s: at that height it counts nothing as having no room, and asks for the same",
		(kind) => {
			const draw = drawOf(kind);
			fc.assert(
				fc.property(values, widths, (given, width) => {
					const asked = draw(given, width, 320).natural;
					fc.pre(asked !== undefined);
					const at = draw(given, width, asked);
					expect(texts(at, "more")).toEqual(texts(draw(given, width, asked + TALLER), "more"));
					expect(at.natural).toBe(asked);
				}),
			);
		},
	);

	it.each(ASKS)("%s: more room than it asks for grows no row", (kind) => {
		const draw = drawOf(kind);
		fc.assert(
			fc.property(values, widths, fc.integer({ min: 1, max: 400 }), (given, width, spare) => {
				const asked = draw(given, width, 320).natural;
				fc.pre(asked !== undefined);
				expect(draw(given, width, asked + spare).plot.height).toBe(
					draw(given, width, asked).plot.height,
				);
			}),
		);
	});

	it.each(ASKS)("%s: asked only how tall, it says what it asks for laid out", (kind) => {
		const found = KINDS[kind];
		if (found === undefined) throw new Error(`no kind ${kind}`);
		fc.assert(
			fc.property(fc.array(numbers, { maxLength: 40 }), widths, (given, width) => {
				const room = sized(width, 320);
				const asked = found.from(given, revenue, { ...room, sizing: true });
				expect(asked.natural).toBe(found.from(given, revenue, room).natural);
				// It lays no row out: its header alone.
				expect(asked.hover).toBeUndefined();
			}),
		);
	});

	it("a grid of more rows than its cells allow asks for the rows it draws, asked only how tall or laid out", () => {
		// 600 columns in 360 pixels: the mark budget (16 shapes a pixel column) has cells for 9
		// rows of the 40. The height asked for is theirs, not the 40's, and it is the same
		// whether the grid is laid out or only asked.
		const rows = Array.from({ length: 40 }, (_, i) => ({ label: `Row ${String(i)}` }));
		const columns = Array.from({ length: 600 }, (_, i) => ({ label: String(i) }));
		const cells = rows.map((_row, r) => columns.map((_column, c) => r + c));
		const draw = (env: Env) =>
			gridChart({ rows, columns, values: cells }, { measure: revenue }, env);
		const room = sized(360, 320);
		const laidOut = draw(room);
		// The names over the columns (a tick's line and 6), then 9 rows of a cell's fullest 30,
		// then the legend under them (the gap under a plot and a tick's line).
		expect(laidOut.natural).toBe(LINE.tick + 6 + 9 * 30 + SPACE.under + LINE.tick);
		expect(draw({ ...room, sizing: true }).natural).toBe(laidOut.natural);
		expect(draw({ ...room, height: laidOut.natural ?? 0 }).natural).toBe(laidOut.natural);
	});

	it("a few bars under a title ask for the title, and a row of the fullest height each", () => {
		// Hand-worked: a title's line (20) and the room under it (12), then three rows of 34.
		const scene = drawOf("ranked bars")([30, 12, 5], 640, 320);
		expect(scene.natural).toBe(20 + 12 + 3 * 34);
	});
});

describe("a chart that fills its height asks for none", () => {
	it.each(FILLS)("%s", (kind) => {
		expect(drawOf(kind)([10, 12, 15, 9], 640, 320).natural).toBeUndefined();
	});
});
