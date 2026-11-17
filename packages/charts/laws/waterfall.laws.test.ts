import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Env,
	measure,
	renderSvg,
	type Scene,
	type SceneNode,
	tableMeasure,
} from "../src/index";
import { type WaterfallStep, waterfallChart } from "../src/kinds/waterfall";
import { BAD, GOOD, MUTED } from "../src/theme";
import { allBounds, numbersIn } from "./scene";
import { overlap, overlappingTexts, rectBoxes, textBoxes } from "./text-boxes";

/**
 * Whatever the steps and whatever the room, a waterfall is a picture a reader can trust: every
 * mark inside it, every number a number, the same steps always the same picture. Each bar starts
 * where the one before it ended, unless it is a total, which stands on zero. A change is good or
 * bad by the measure's `better`, never by its direction alone. No text overlaps another, and no
 * number is written over a bar.
 */

/** A step's name: any text but the words the SVG law looks for. */
const names = fc
	.string({ minLength: 1, maxLength: 28 })
	.filter((name) => !/NaN|undefined|Infinity/u.test(name));

const stepsOf: fc.Arbitrary<WaterfallStep[]> = fc.array(
	fc
		.record({
			label: names,
			value: fc.integer({ min: -60_000, max: 90_000 }),
			kind: fc.constantFrom("total" as const, "change" as const, "none" as const),
		})
		.map(({ kind, ...step }) => (kind === "none" ? step : { ...step, kind })),
	{ maxLength: 10 },
);

const envs: fc.Arbitrary<Env> = fc
	.record({
		width: fc.integer({ min: 240, max: 1000 }),
		height: fc.integer({ min: 160, max: 520 }),
	})
	.map((size) => ({ ...size, measure: tableMeasure, locale: "en-US" }));

const OPTIONS = [
	{ measure: measure("MRR", { currency: "USD" }) },
	{
		title: "A title long enough that a narrow chart must cut it short",
		subtitle: "And more",
		measure: measure("Backlog", { whole: true, better: "down" }),
	},
	{ title: "MRR", source: "Source: billing", measure: measure("MRR", { better: "up" }) },
] as const;

const options = fc.integer({ min: 0, max: 2 });
const optionsAt = (at: number) => OPTIONS[at % OPTIONS.length] ?? OPTIONS[0];
const chart = (steps: readonly WaterfallStep[], env: Env, at: number): Scene =>
	waterfallChart(steps, optionsAt(at), env);

const bars = (nodes: readonly SceneNode[]) =>
	nodes.flatMap((n) =>
		n.kind === "rect" && (n.part === "total" || n.part === "change") ? [n] : [],
	);

/** The running total before and after each step, worked out here apart from the chart's own. */
function walk(steps: readonly WaterfallStep[]) {
	const after: number[] = [];
	for (const step of steps)
		after.push(step.kind === "total" ? step.value : (after.at(-1) ?? 0) + step.value);
	const before = steps.map((step, i) => (step.kind === "total" ? 0 : (after[i - 1] ?? 0)));
	return { before, after };
}

/** Where a bar's data end is in pixels, by which way it runs. */
const dataEnd = (bar: { x: number; width: number }, from: number, to: number) =>
	to > from ? bar.x + bar.width : bar.x;

/**
 * For each change whose bar and the bar before it are longer than their least width: how far
 * its start is from where the bar before it ends.
 */
function seams(scene: Scene, steps: readonly WaterfallStep[]): number[] {
	const drawn = bars(scene.nodes);
	const { before, after } = walk(steps);
	return drawn.flatMap((bar, i) => {
		const step = steps[i];
		const prior = drawn[i - 1];
		if (step === undefined || prior === undefined || step.kind === "total") return [];
		if (bar.width <= 1 || prior.width <= 1) return [];
		const start = step.value > 0 ? bar.x : bar.x + bar.width;
		return [Math.abs(start - dataEnd(prior, before[i - 1] ?? 0, after[i - 1] ?? 0))];
	});
}

/** Each bar's pixels per unit, for bars longer than their least width. */
function scales(scene: Scene, steps: readonly WaterfallStep[]): number[] {
	const { before, after } = walk(steps);
	return bars(scene.nodes).flatMap((bar, i) => {
		const span = Math.abs((after[i] ?? 0) - (before[i] ?? 0));
		return bar.width > 1.5 && span > 0 ? [bar.width / span] : [];
	});
}

/** How far each bar's pixels per unit is from the first bar's. */
const spread = (scene: Scene, steps: readonly WaterfallStep[]) => {
	const per = scales(scene, steps);
	return per.map((scale) => Math.abs(scale - (per[0] ?? scale)) / scale);
};

/** The colour each bar should wear, by its kind, its sign and the measure's `better`. */
const wanted = (steps: readonly WaterfallStep[], better: "up" | "down" | undefined) =>
	steps.map((step) => {
		if (step.kind === "total" || step.value === 0) return MUTED;
		return step.value > 0 === (better !== "down") ? GOOD : BAD;
	});

/** Every value written over a bar of the scene. */
const valuesOnBars = (scene: Scene, env: Env) => {
	const all = [...rectBoxes(scene, "total"), ...rectBoxes(scene, "change")];
	return textBoxes(scene, env.measure)
		.filter((t) => t.part === "value" && all.some((bar) => overlap(t.box, bar)))
		.map((t) => t.text);
};

describe("a waterfall", () => {
	it("draws every mark inside the picture", () => {
		fc.assert(
			fc.property(stepsOf, envs, options, (steps, env, at) => {
				for (const box of allBounds(chart(steps, env, at), env.measure)) {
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
			fc.property(stepsOf, envs, options, (steps, env, at) => {
				const scene = chart(steps, env, at);
				expect(numbersIn(scene).every((n) => Number.isFinite(n))).toBe(true);
				expect(renderSvg(scene)).not.toMatch(/NaN|undefined|Infinity/u);
			}),
		);
	});

	it("draws the same picture from the same steps, and says what it shows", () => {
		fc.assert(
			fc.property(stepsOf, envs, options, (steps, env, at) => {
				const scene = chart(steps, env, at);
				expect(JSON.stringify(chart(steps, env, at))).toBe(JSON.stringify(scene));
				expect(scene.summary.length).toBeGreaterThan(0);
			}),
		);
	});

	it("starts each change where the bar before it ends, its length the change", () => {
		fc.assert(
			fc.property(stepsOf, envs, options, (steps, env, at) => {
				const scene = chart(steps, env, at);
				for (const gap of seams(scene, steps)) expect(gap).toBeLessThan(1e-6);
				for (const off of spread(scene, steps)) expect(off).toBeLessThan(1e-9);
			}),
		);
	});

	it("colours a change by the measure's better, and a total quietly", () => {
		fc.assert(
			fc.property(stepsOf, envs, options, (steps, env, at) => {
				const fills = bars(chart(steps, env, at).nodes).map((n) => n.fill);
				const want = wanted(steps, optionsAt(at).measure.better).slice(0, fills.length);
				expect(fills).toEqual(want);
			}),
		);
	});

	it("never lets two texts overlap, nor writes a value over a bar", () => {
		fc.assert(
			fc.property(stepsOf, envs, options, (steps, env, at) => {
				const scene = chart(steps, env, at);
				expect(overlappingTexts(scene, env.measure)).toEqual([]);
				expect(valuesOnBars(scene, env)).toEqual([]);
			}),
		);
	});
});
