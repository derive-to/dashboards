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
import { flowOf } from "../src/kinds/funnel-flow";
import { allBounds, numbersIn } from "./scene";
import { overlappingTexts } from "./text-boxes";

/**
 * Whatever the steps and whatever the room, a funnel is a picture a reader can trust: every
 * mark inside it, every number a number, the same steps always the same picture. Its bars all
 * start at one edge with lengths in proportion to their values, no two texts overlap, the step
 * marked as the leak is the one that keeps the smallest share, and a step with no value breaks
 * the chain: no rate is worked out across it.
 */

/** A step's name: any text but the words the SVG law looks for. */
const names = fc
	.string({ minLength: 1, maxLength: 28 })
	.filter((name) => !/NaN|undefined|Infinity/u.test(name));

const values = fc.oneof(
	{ weight: 5, arbitrary: fc.integer({ min: 0, max: 90_000 }) },
	{ weight: 1, arbitrary: fc.constant(null) },
);

const stepsOf: fc.Arbitrary<FunnelStep[]> = fc.array(fc.record({ label: names, value: values }), {
	maxLength: 10,
});

const envs: fc.Arbitrary<Env> = fc
	.record({
		width: fc.integer({ min: 240, max: 1000 }),
		height: fc.integer({ min: 160, max: 520 }),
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

/** The rects of a part, in drawing order. */
const rects = (nodes: readonly SceneNode[], part: string) =>
	nodes.flatMap((n) => (n.kind === "rect" && n.part === part ? [n] : []));

/** Pixels per unit of each bar long enough not to be held at its least width. */
const scales = (scene: Scene, steps: readonly FunnelStep[]) =>
	rects(scene.nodes, "bar").flatMap((bar) => {
		const value = steps[Number(bar.key)]?.value ?? 0;
		return bar.width > 1.5 && value > 0 ? [bar.width / value] : [];
	});

/** How far each bar's pixels per unit is from the first bar's. */
const spread = (scene: Scene, steps: readonly FunnelStep[]) => {
	const per = scales(scene, steps);
	return per.map((scale) => Math.abs(scale - (per[0] ?? scale)) / scale);
};

/** Whether the step marked as the leak keeps no larger a share than any other step. */
const leakIsLowest = (list: readonly (number | null)[]) => {
	const flow = flowOf(list);
	const known = flow.rate.filter((r): r is number => r !== null);
	if (flow.leak === null) return known.length < 2;
	const marked = flow.rate[flow.leak] ?? Number.POSITIVE_INFINITY;
	return known.length >= 2 && known.every((r) => marked <= r);
};

/** The rates on either side of every step with no value. */
const ratesAcrossGaps = (list: readonly (number | null)[]) => {
	const rate = flowOf(list).rate;
	return list.flatMap((v, i) => (v === null ? [rate[i] ?? null, rate[i + 1] ?? null] : []));
};

describe("a funnel", () => {
	it("draws every mark inside the picture", () => {
		fc.assert(
			fc.property(stepsOf, envs, headers, (steps, env, header) => {
				for (const box of allBounds(chart(steps, env, header), env.measure)) {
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
