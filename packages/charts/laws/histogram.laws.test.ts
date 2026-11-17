import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Env,
	measure,
	renderSvg,
	type Scene,
	type TextNode,
	tableMeasure,
} from "../src/index";
import { histogramChart } from "../src/kinds/histogram";
import { binsOf } from "../src/kinds/histogram-bins";
import { allBounds, numbersIn } from "./scene";

/**
 * A histogram, whatever the values and the room: every mark is inside the picture, every number
 * is a number, the same values draw the same picture, every finite value is counted in exactly
 * one bin, no two references' names overlap, and the summary's share of a range is right.
 */
const values = fc.array(
	fc.oneof(
		{ weight: 6, arbitrary: fc.double({ min: -1e6, max: 1e6, noNaN: true }) },
		{ weight: 3, arbitrary: fc.integer({ min: 0, max: 2000 }) },
		{ weight: 1, arbitrary: fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, 7) },
	),
	{ maxLength: 400 },
);

const envs: fc.Arbitrary<Env> = fc
	.record({
		width: fc.integer({ min: 240, max: 1000 }),
		height: fc.integer({ min: 160, max: 520 }),
	})
	.map((size) => ({ ...size, measure: tableMeasure, locale: "en-US" }));

const references = fc.array(
	fc.record({ value: fc.integer({ min: -1000, max: 3000 }), label: fc.string({ maxLength: 20 }) }),
	{ maxLength: 4 },
);

const looks = fc.record({
	references,
	bins: fc.option(fc.integer({ min: 1, max: 200 }), { nil: undefined }),
	highlight: fc.option(
		fc.tuple(fc.integer({ min: -100, max: 2000 }), fc.integer({ min: -100, max: 2000 })),
		{
			nil: undefined,
		},
	),
});

type Look = {
	references: { value: number; label: string }[];
	bins: number | undefined;
	highlight: [number, number] | undefined;
};

const HEADER = {
	title: "A title long enough that a narrow chart must cut it short",
	subtitle: "And what it shows",
};
const ms = measure("Response time");

const draw = (given: readonly number[], env: Env, look: Look) =>
	histogramChart(
		given,
		{
			...HEADER,
			measure: ms,
			references: look.references,
			...(look.bins === undefined ? {} : { bins: look.bins }),
			...(look.highlight === undefined ? {} : { highlight: look.highlight }),
		},
		env,
	);

const finite = (given: readonly number[]) => given.filter((v) => Number.isFinite(v));

/** The references' names, as texts. */
const names = (scene: Scene) =>
	scene.nodes.filter((n): n is TextNode => n.kind === "text" && n.part === "reference");

/** Whether no two of the names' boxes overlap. */
function namesApart(scene: Scene): boolean {
	const boxes = allBounds({ ...scene, nodes: names(scene) }, tableMeasure);
	return boxes.every((a, i) =>
		boxes
			.slice(i + 1)
			.every(
				(b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
			),
	);
}

/** The share of values in a range, as the summary writes it. */
function shareText(given: readonly number[], range: readonly [number, number]): string {
	const low = Math.min(...range);
	const high = Math.max(...range);
	const share = given.filter((v) => v >= low && v <= high).length / given.length;
	return `${new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 }).format(share)} of values`;
}

describe("a histogram", () => {
	it("draws every mark inside the picture", () => {
		fc.assert(
			fc.property(values, envs, looks, (given, env, look) => {
				for (const box of allBounds(draw(given, env, look), env.measure)) {
					expect(box.left).toBeGreaterThanOrEqual(-0.5);
					expect(box.top).toBeGreaterThanOrEqual(-0.5);
					expect(box.right).toBeLessThanOrEqual(env.width + 0.5);
					expect(box.bottom).toBeLessThanOrEqual(env.height + 0.5);
				}
			}),
		);
	});

	it("holds no number that is not a number, in the scene or in its SVG", () => {
		fc.assert(
			fc.property(values, envs, looks, (given, env, look) => {
				const scene = draw(given, env, look);
				expect(numbersIn(scene).every((n) => Number.isFinite(n))).toBe(true);
				expect(renderSvg(scene)).not.toMatch(/NaN|undefined|Infinity/u);
			}),
		);
	});

	it("draws the same picture from the same values, and says what it shows", () => {
		fc.assert(
			fc.property(values, envs, looks, (given, env, look) => {
				const scene = draw(given, env, look);
				expect(JSON.stringify(draw(given, env, look))).toBe(JSON.stringify(scene));
				expect(scene.summary.length).toBeGreaterThan(0);
			}),
		);
	});

	it("counts every finite value in exactly one bin", () => {
		fc.assert(
			fc.property(values, fc.integer({ min: 6, max: 1000 }), (given, width) => {
				const bins = binsOf(finite(given), { width });
				expect(bins.reduce((sum, b) => sum + b.count, 0)).toBe(finite(given).length);
				expect(bins.length).toBeLessThanOrEqual(Math.max(1, Math.floor(width / 6)));
			}),
		);
	});

	it("never lets two references' names overlap", () => {
		fc.assert(
			fc.property(values, envs, looks, (given, env, look) => {
				expect(namesApart(draw(given, env, look))).toBe(true);
			}),
		);
	});

	it("says the share of values inside a highlighted range", () => {
		fc.assert(
			fc.property(
				fc.array(fc.integer({ min: 0, max: 2000 }), { minLength: 1, maxLength: 300 }),
				fc.tuple(fc.integer({ min: 0, max: 2000 }), fc.integer({ min: 0, max: 2000 })),
				envs,
				(given, highlight, env) => {
					const scene = histogramChart(given, { measure: ms, highlight }, env);
					expect(scene.summary).toContain(shareText(given, highlight));
				},
			),
		);
	});
});
