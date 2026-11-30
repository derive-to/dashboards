import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Env,
	type GridData,
	type GridOptions,
	gridChart,
	pairKey,
	type Scene,
	type SceneNode,
	type Value,
} from "../src/index";
import { measures, numbers, roomyEnvs, settled, values } from "./arbitraries";
import { bestIn, grids } from "./grid-cases";
import { asBounds, type Bounds, of, overlap, strengthIn, textBoxes } from "./scene";

/**
 * A grid says what its shades mean in a legend under its rows: the least value of the range the
 * shade runs between, a ramp of five steps from the palest shade to the deepest, the most value,
 * and the measure's name. The laws, for any grid:
 *
 * - its two numbers are the range's ends as the measure's tick writes them: the range given,
 *   else the data's own least and most;
 * - its first step is filled as a cell holding the least value is, its last as one holding the
 *   most, and its steps run left to right in equal widths, deeper to the right in one hue;
 * - all of it is inside the picture, under every cell and the line that counts the rows left
 *   out, and no two of its parts overlap;
 * - drawn at the height it asks for, a grid draws every row and its legend, and asked only how
 *   tall it would be, it says that height;
 * - there is none when no cell is drawn, or the two ends are one value or read alike;
 * - as the width shrinks the key of the best cell goes first, then the measure's name, then the
 *   whole legend, and nothing in it is ever cut;
 * - the key of the best cell is written only where a cell is outlined, in the measure's own
 *   word for it: the highest, or the lowest where lower is better.
 */

/** The legend's texts, left to right, and the steps of its ramp, left to right. */
function legendOf(scene: Scene) {
	const texts = of(scene, "legend", "text").toSorted((a, b) => a.x - b.x);
	const steps = of(scene, "legend", "rect").toSorted((a, b) => a.x - b.x);
	return { texts, steps };
}

/** The ends the shade runs between: the range given when both its ends are finite, else the data's own. */
function endsOf(data: GridData<Value>, range: GridOptions["range"]): [number, number] | undefined {
	if (range?.every((end) => Number.isFinite(end)) === true)
		return [Math.min(...range), Math.max(...range)];
	const all = data.values.flat().flatMap((value) => {
		const kept = settled(value);
		return kept === null ? [] : [kept];
	});
	return all.length === 0 ? undefined : [Math.min(...all), Math.max(...all)];
}

type Write = (value: number) => string;

/**
 * Whether a legend is owed by its ends: two values that the measure writes apart, short as a
 * tick is or, where those read alike, in full.
 */
const telling = (ends: [number, number] | undefined, measure: { tick: Write; text: Write }) =>
	ends !== undefined &&
	ends[0] !== ends[1] &&
	[measure.tick, measure.text].some((write) => write(ends[0]) !== write(ends[1]));

/** A grid drawn at the height it asks for, or as given when it asks for none. */
function atNatural(data: GridData, options: GridOptions, env: Env): Scene {
	const asked = gridChart(data, options, env).natural;
	return asked === undefined
		? gridChart(data, options, env)
		: gridChart(data, options, { ...env, height: asked });
}

/** A picture wide enough that a legend fits beside any row names the cases give. */
const wide = roomyEnvs.map((env) => ({ ...env, width: Math.max(640, env.width) }));

/**
 * A grid every cell of which has a key of its own, and a last row that holds the two ends of the
 * range the shade runs between: so a law can find the cells that hold the least and the most.
 */
const endsGrids = fc
	.record({
		rows: fc.integer({ min: 1, max: 6 }),
		columns: fc.integer({ min: 2, max: 8 }),
		cells: fc.array(values, { minLength: 48, maxLength: 48 }),
		range: fc.option(fc.tuple(numbers, numbers), { nil: undefined }),
		diverging: fc.boolean(),
		measure: measures,
	})
	.map(({ rows, columns, cells, range, ...options }) => {
		const columnNames = Array.from({ length: columns }, (_v, c) => ({ label: `C${String(c)}` }));
		const given: GridData<Value> = {
			rows: Array.from({ length: rows }, (_v, r) => ({ label: `R${String(r)}` })),
			columns: columnNames,
			values: Array.from({ length: rows }, (_v, r) =>
				columnNames.map((_c, c) => cells[r * columns + c] ?? null),
			),
		};
		const ends = endsOf(given, range);
		const data: GridData =
			ends === undefined
				? given
				: {
						rows: [...given.rows, { label: "ends" }],
						columns: columnNames,
						values: [...given.values, [ends[0], ends[1]]],
					};
		const ranged: GridOptions = { ...options, ...(range === undefined ? {} : { range }) };
		return { data, options: ranged, ends };
	});

/** How a rect is filled: its colour and how strong. */
const fillOf = (node: SceneNode | undefined) =>
	node?.kind === "rect" ? { fill: node.fill, opacity: node.opacity } : undefined;

/** The cell drawn at a row and a column, by its key. */
const cellAt = (scene: Scene, row: string, column: string) =>
	of(scene, "cell", "rect").find((cell) => cell.key === pairKey(row, column));

/** The box of every legend node: its texts and its steps. */
const legendBoxes = (scene: Scene, env: Env): Bounds[] => [
	...textBoxes(scene, env.measure)
		.filter((text) => text.part === "legend")
		.map((text) => text.box),
	...legendOf(scene).steps.map((step) => asBounds(step)),
];

/** The lowest edge of the cells and of the line that counts the rows left out. */
function rowsBottom(scene: Scene, env: Env): number {
	const cells = of(scene, "cell", "rect").map((cell) => cell.y + cell.height);
	const more = textBoxes(scene, env.measure)
		.filter((text) => text.part === "more")
		.map((text) => text.box.bottom);
	return Math.max(Number.NEGATIVE_INFINITY, ...cells, ...more);
}

/** How much of a legend is drawn: none, its numbers and ramp, those and the measure's name, or those and the key of the best cell. */
const levelOf = (scene: Scene) => legendOf(scene).texts.length;

describe("a grid chart's legend", () => {
	it("writes the ends of the range its shade runs between, as the measure's tick writes them, or in full where those read alike", () => {
		fc.assert(
			fc.property(grids, fc.boolean(), ({ data, env, options }, diverging) => {
				const scene = gridChart(data(false), { ...options, diverging }, env);
				const { texts } = legendOf(scene);
				// With no range given, the shade runs between the ends of the rows drawn.
				const given = data(true);
				const rowsDrawn = of(scene, "name", "text").length;
				const ends = endsOf({ ...given, values: given.values.slice(0, rowsDrawn) }, options.range);
				fc.pre(texts.length > 0 && ends !== undefined);
				const { tick, text } = options.measure;
				const short = ends?.map((end) => tick(end));
				const full = ends?.map((end) => text(end));
				// Never two ends that read alike, and always in one of the measure's two writings.
				const drawn = texts.slice(0, 2).map((node) => node.text);
				expect(drawn[0]).not.toBe(drawn[1]);
				expect([short, full]).toContainEqual(drawn);
			}),
		);
	});

	it("fills its first step as a cell holding the least value and its last as one holding the most, its steps in order", () => {
		fc.assert(
			fc.property(endsGrids, wide, ({ data, options, ends }, env) => {
				const scene = atNatural(data, options, env);
				const { steps } = legendOf(scene);
				fc.pre(steps.length > 0 && ends !== undefined);
				expect(fillOf(steps[0])).toEqual(fillOf(cellAt(scene, "ends", "C0")));
				expect(fillOf(steps.at(-1))).toEqual(fillOf(cellAt(scene, "ends", "C1")));
				const width = steps[0]?.width ?? 0;
				expect(
					steps.every(
						(step, i) => i === 0 || Math.abs(step.x - (steps[i - 1]?.x ?? 0) - width) < 1e-9,
					),
				).toBe(true);
				// In one hue the shade only deepens to the right; with two it passes through the palest.
				// Shades are fractions of the span, which a double can't divide finely below its least
				// normal number (2.5e-323 to 3e-323 has two steps of precision), so a span that small
				// is left out of this part.
				fc.pre(ends !== undefined && ends[1] - ends[0] >= 2 ** -1022);
				const one = steps.every((step) => step.fill === steps[0]?.fill);
				const deepening = steps.every(
					(step, i) => i === 0 || strengthIn(step) >= strengthIn(steps[i - 1] ?? {}),
				);
				expect(!one || deepening).toBe(true);
			}),
		);
	});

	it("lies inside the picture, under every cell and the count of rows left out, its parts apart", () => {
		fc.assert(
			fc.property(grids, ({ data, env, options }) => {
				const scene = gridChart(data(false), options, env);
				const boxes = legendBoxes(scene, env);
				const bottom = rowsBottom(scene, env);
				const outside = boxes.filter(
					(box) => box.left < 0 || box.top < 0 || box.right > env.width || box.bottom > env.height,
				);
				expect(outside).toEqual([]);
				expect(boxes.filter((box) => box.top < bottom)).toEqual([]);
				const texts = textBoxes(scene, env.measure).filter((text) => text.part === "legend");
				const parts = [
					...texts.map((text) => text.box),
					...legendOf(scene).steps.map((step) => asBounds(step)),
				];
				const clashes = texts.flatMap((text) =>
					parts.filter((other) => other !== text.box && overlap(text.box, other)),
				);
				expect(clashes).toEqual([]);
			}),
		);
	});

	it("drawn at the height it asks for, draws every row and its legend; asked only how tall, says that height", () => {
		fc.assert(
			fc.property(grids, wide, ({ data, options }, env) => {
				const given = data(false);
				const asked = gridChart(given, options, env).natural;
				fc.pre(asked !== undefined);
				const at = gridChart(given, options, { ...env, height: asked });
				expect(at.left).toBeUndefined();
				const owed = telling(endsOf(data(true), options.range), options.measure);
				// With the room it asks for, the best cell is drawn if there is one, and so is its key
				// where the width holds it.
				const keyed = bestIn(data(true), options.measure.better) !== undefined;
				expect(owed ? (keyed ? [3, 4] : [3]) : [0]).toContain(levelOf(at));
				expect(gridChart(given, options, { ...env, sizing: true }).natural).toBe(asked);
			}),
		);
	});

	it("is not drawn when no cell is, or when its two ends are one value or read alike", () => {
		fc.assert(
			fc.property(grids, numbers, ({ data, env, options }, one) => {
				const scene = gridChart(data(false), options, env);
				const ends = endsOf(data(true), options.range);
				const owedNone = of(scene, "cell", "rect").length === 0 || !telling(ends, options.measure);
				expect(owedNone ? legendBoxes(scene, env) : []).toEqual([]);
				const { range: _range, ...unranged } = options;
				const flat = { ...data(true), values: data(true).values.map((row) => row.map(() => one)) };
				expect(levelOf(gridChart(flat, unranged, env))).toBe(0);
			}),
		);
	});

	it("as the width shrinks gives up the measure's name first, then the whole legend, and never cuts it", () => {
		fc.assert(
			fc.property(grids, fc.integer({ min: 1, max: 1400 }), ({ data, env, options }, less) => {
				const given = data(false);
				const wider = gridChart(given, options, env);
				const narrower = gridChart(given, options, {
					...env,
					width: Math.max(1, env.width - less),
				});
				for (const scene of [wider, narrower]) {
					const { texts } = legendOf(scene);
					expect([0, 2, 3, 4]).toContain(texts.length);
					expect(texts.filter((text) => text.full !== undefined)).toEqual([]);
					// A third text is the measure's name, whole.
					expect(texts.slice(2, 3).map((text) => text.text)).toEqual(
						texts.slice(2, 3).map(() => options.measure.label),
					);
					// A fourth keys the cell outlined, in the word for the measure's better way.
					const word = options.measure.better === "down" ? "Lowest" : "Highest";
					expect(texts.slice(3).map((text) => text.text)).toEqual(texts.slice(3).map(() => word));
					expect(of(scene, "best", "path")).toHaveLength(
						Math.max(texts.length - 3, of(scene, "best", "path").length),
					);
				}
				expect(levelOf(narrower)).toBeLessThanOrEqual(levelOf(wider));
			}),
		);
	});
});
