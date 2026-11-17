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
import { type FunnelStep, funnelChart } from "../src/kinds/funnel";
import { clean, leakIsLowest, ratesAcrossGaps, ratesAgree } from "./funnel-flow";
import { allBounds, numbersIn, sizes } from "./scene";
import { overlappingTexts } from "./text-boxes";

/**
 * Whatever the steps and whatever the room, a funnel is a picture a reader can trust: every
 * mark inside it, every number a number, the same steps always the same picture. Its bars all
 * start at one edge with lengths in proportion to their values, no two texts overlap, the step
 * marked as the leak is the one that keeps the smallest share, and a step with no value breaks
 * the chain: no rate is worked out across it. A value that is not finite is a missing value,
 * and the steps that do not fit are the last ones, counted in words under the ones drawn.
 */

/** A step's name: any text but the words the SVG law looks for. */
const names = fc
	.string({ minLength: 1, maxLength: 28 })
	.filter((name) => !/NaN|undefined|Infinity/u.test(name));

const values = fc.oneof(
	{ weight: 5, arbitrary: fc.integer({ min: 0, max: 90_000 }) },
	{ weight: 1, arbitrary: fc.constant(null) },
	{ weight: 1, arbitrary: fc.double({ min: 1e-6, max: 1e12, noNaN: true }) },
	{
		weight: 1,
		arbitrary: fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
	},
);

const step = fc.record({ label: names, value: values });
const stepsOf: fc.Arbitrary<FunnelStep[]> = fc.oneof(
	{ weight: 4, arbitrary: fc.array(step, { maxLength: 10 }) },
	{ weight: 1, arbitrary: fc.array(step, { maxLength: 200 }) },
);

/** Any size, from a thumbnail to a wall. */
const envs: fc.Arbitrary<Env> = fc
	.record({
		width: fc.integer({ min: 120, max: 1600 }),
		height: fc.integer({ min: 80, max: 900 }),
	})
	.map((size) => ({ ...size, measure: tableMeasure, locale: "en-US" }));

const HEADERS = [
	{},
	{ title: "A title long enough that a narrow chart must cut it short", subtitle: "And more" },
	{ title: "Signups", source: "Source: product events" },
];

const chart = (steps: readonly FunnelStep[], env: Env, header: number): Scene =>
	funnelChart(steps, { ...HEADERS[header % HEADERS.length], measure: measure("People") }, env);

const headers = fc.integer({ min: 0, max: 2 });

/** The steps with every value that is not finite written as a missing one. */
const missing = (steps: readonly FunnelStep[]) =>
	steps.map((s) => ({ label: s.label, value: clean(s.value) }));

/** The rects of a part, in drawing order. */
const rects = (nodes: readonly SceneNode[], part: string) =>
	nodes.flatMap((n) => (n.kind === "rect" && n.part === part ? [n] : []));

/** The texts of a part, in drawing order. */
const texts = (scene: Scene, part: string) =>
	scene.nodes.flatMap((n) => (n.kind === "text" && n.part === part ? [n] : []));

/** Pixels per unit of each bar long enough not to be held at its least width. */
const scales = (scene: Scene, steps: readonly FunnelStep[]) =>
	rects(scene.nodes, "bar").flatMap((bar) => {
		const value = clean(steps[Number(bar.key)]?.value ?? null) ?? 0;
		return bar.width > 1.5 && value > 0 ? [bar.width / value] : [];
	});

/** How far each bar's pixels per unit is from the first bar's. */
const spread = (scene: Scene, steps: readonly FunnelStep[]) => {
	const per = scales(scene, steps);
	return per.map((scale) => Math.abs(scale - (per[0] ?? scale)) / scale);
};

/**
 * Whether the steps drawn are the first ones and the rest are counted under them: the line that
 * counts them says how many and sits under the last row, and the summary says how many are shown.
 */
function countsTheRest(scene: Scene, steps: readonly FunnelStep[]): boolean {
	const titles = (scene.hover?.stops ?? []).map((s) => s.title);
	const first = titles.every((t, i) => t === steps[i]?.label);
	const hidden = steps.length - titles.length;
	if (hidden === 0) return first && texts(scene, "more").length === 0;
	const shown = `${String(titles.length)} of ${String(steps.length)} shown`;
	return first && scene.summary.includes(shown) && lineCounts(scene, hidden);
}

/**
 * Whether one line under every row drawn says how many are left out. A picture with no room for
 * a row has none for the line either; the summary still counts them.
 */
function lineCounts(scene: Scene, hidden: number): boolean {
	const more = texts(scene, "more");
	const rows = texts(scene, "name");
	if (rows.length === 0 && more.length === 0) return true;
	const under = rows.every((n) => n.y < (more[0]?.y ?? 0));
	return under && more.length === 1 && more[0]?.text === `and ${String(hidden)} more`;
}

describe("a funnel", () => {
	it("draws every mark inside the picture, none of negative size", () => {
		fc.assert(
			fc.property(stepsOf, envs, headers, (steps, env, header) => {
				const scene = chart(steps, env, header);
				for (const box of allBounds(scene, env.measure)) {
					expect(box.left).toBeGreaterThanOrEqual(-0.5);
					expect(box.top).toBeGreaterThanOrEqual(-0.5);
					expect(box.right).toBeLessThanOrEqual(env.width + 0.5);
					expect(box.bottom).toBeLessThanOrEqual(env.height + 0.5);
				}
				expect(sizes(scene).filter((n) => n < 0)).toEqual([]);
			}),
		);
	});

	it("holds no number that is not a number, in the scene or in its SVG", () => {
		fc.assert(
			fc.property(stepsOf, envs, headers, (steps, env, header) => {
				const scene = chart(steps, env, header);
				expect(numbersIn(scene).every((n) => Number.isFinite(n))).toBe(true);
				expect(renderSvg(scene)).not.toMatch(/NaN|undefined|Infinity/u);
			}),
		);
	});

	it("draws the same picture from the same steps, and says what it shows", () => {
		fc.assert(
			fc.property(stepsOf, envs, headers, (steps, env, header) => {
				const scene = chart(steps, env, header);
				expect(JSON.stringify(chart(steps, env, header))).toBe(JSON.stringify(scene));
				expect(scene.summary.length).toBeGreaterThan(0);
			}),
		);
	});

	it("draws a value that is not finite as a missing value", () => {
		fc.assert(
			fc.property(stepsOf, envs, headers, (steps, env, header) => {
				expect(JSON.stringify(chart(steps, env, header))).toBe(
					JSON.stringify(chart(missing(steps), env, header)),
				);
			}),
		);
	});

	it("draws the first steps that fit and counts the rest under them", () => {
		fc.assert(
			fc.property(stepsOf, envs, headers, (steps, env, header) => {
				expect(countsTheRest(chart(steps, env, header), steps)).toBe(true);
			}),
		);
	});

	it("starts every bar at one edge, with lengths in proportion to the values", () => {
		fc.assert(
			fc.property(stepsOf, envs, headers, (steps, env, header) => {
				const scene = chart(steps, env, header);
				const starts = [...rects(scene.nodes, "bar"), ...rects(scene.nodes, "lost")].map(
					(r) => r.x,
				);
				expect(new Set(starts).size).toBeLessThanOrEqual(1);
				for (const off of spread(scene, steps)) expect(off).toBeLessThan(1e-9);
			}),
		);
	});

	it("never lets two texts overlap", () => {
		fc.assert(
			fc.property(stepsOf, envs, headers, (steps, env, header) => {
				expect(overlappingTexts(chart(steps, env, header), env.measure)).toEqual([]);
			}),
		);
	});

	it("marks at most one leak", () => {
		fc.assert(
			fc.property(stepsOf, envs, headers, (steps, env, header) => {
				const leaks = chart(steps, env, header).nodes.filter((n) => n.part === "leak");
				expect(leaks.length).toBeLessThanOrEqual(1);
			}),
		);
	});
});

describe("the flow through a funnel", () => {
	const lists = fc.array(values, { maxLength: 12 });

	it("works out each rate as the step's value over the one before's", () => {
		fc.assert(
			fc.property(lists, (list) => {
				expect(ratesAgree(list)).toBe(true);
			}),
		);
	});

	it("marks as the leak the step that keeps the smallest share, once two rates are known", () => {
		fc.assert(
			fc.property(lists, (list) => {
				expect(leakIsLowest(list)).toBe(true);
			}),
		);
	});

	it("works out no rate across a step with no value", () => {
		fc.assert(
			fc.property(lists, (list) => {
				expect(ratesAcrossGaps(list).filter((r) => r !== null)).toEqual([]);
			}),
		);
	});
});
