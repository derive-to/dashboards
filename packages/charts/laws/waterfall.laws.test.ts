import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Env, measure, renderSvg, type Scene, tableMeasure } from "../src/index";
import { type WaterfallStep, waterfallChart } from "../src/kinds/waterfall";
import { allBounds, numbersIn, sizes } from "./scene";
import { overlappingTexts } from "./text-boxes";
import {
	bars,
	clean,
	counted,
	drawnRows,
	firstThatFit,
	joinsAcrossGap,
	miscoloured,
	missing,
	seams,
	spread,
	valuesOnBars,
} from "./waterfall-rows";

/**
 * Whatever the steps and whatever the room, a waterfall is a picture a reader can trust: every
 * mark inside it, every number a number, the same steps always the same picture. Each bar starts
 * where the one before it ended, unless it is a total, which stands on zero. A change is good or
 * bad by the measure's `better`, never by its direction alone. No text overlaps another, and no
 * number is written over a bar. A value that is not finite is a missing value: its row changes
 * nothing and shows its name only. The rows drawn are the first that fit, and a closing total.
 */

/** A step's name: any text but the words the SVG law looks for. */
const names = fc
	.string({ minLength: 1, maxLength: 28 })
	.filter((name) => !/NaN|undefined|Infinity/u.test(name));

const values = fc.oneof(
	{ weight: 8, arbitrary: fc.integer({ min: -60_000, max: 90_000 }) },
	{ weight: 1, arbitrary: fc.double({ min: -1e12, max: 1e12, noNaN: true }) },
	{
		weight: 1,
		arbitrary: fc
			.tuple(fc.boolean(), fc.double({ min: 1e-6, max: 1e-3, noNaN: true }))
			.map(([below, size]) => (below ? -size : size)),
	},
	{ weight: 1, arbitrary: fc.constant(null) },
	{
		weight: 1,
		arbitrary: fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
	},
);

const step: fc.Arbitrary<WaterfallStep> = fc
	.record({
		label: names,
		value: values,
		kind: fc.constantFrom("total" as const, "change" as const, "none" as const),
	})
	.map(({ kind, ...given }) => (kind === "none" ? given : { ...given, kind }));

const stepsOf: fc.Arbitrary<WaterfallStep[]> = fc.oneof(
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

describe("a waterfall", () => {
	it("draws every mark inside the picture, none of negative size", () => {
		fc.assert(
			fc.property(stepsOf, envs, options, (steps, env, at) => {
				const scene = chart(steps, env, at);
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

	it("draws a value that is not finite as a missing value, its row a name alone", () => {
		fc.assert(
			fc.property(stepsOf, envs, options, (steps, env, at) => {
				const scene = chart(steps, env, at);
				expect(JSON.stringify(scene)).toBe(JSON.stringify(chart(missing(steps), env, at)));
				const empty = bars(scene.nodes).filter(
					(b) => clean(steps[Number(b.key)]?.value ?? null) === null,
				);
				expect(empty).toEqual([]);
			}),
		);
	});

	it("starts each change where the bar before it ends, its length the change", () => {
		fc.assert(
			fc.property(stepsOf, envs, options, (steps, env, at) => {
				const scene = chart(steps, env, at);
				for (const gap of seams(scene, steps)) expect(gap).toBeLessThan(1e-6);
				for (const off of spread(scene, steps)) expect(off).toBeLessThan(1e-6);
			}),
		);
	});

	it("colours every change drawn by the measure's better, and every total quietly", () => {
		fc.assert(
			fc.property(stepsOf, envs, options, (steps, env, at) => {
				const scene = chart(steps, env, at);
				expect(miscoloured(scene, steps, optionsAt(at).measure.better)).toEqual([]);
			}),
		);
	});

	it("draws the first rows that fit and a closing total, and counts the rest", () => {
		fc.assert(
			fc.property(stepsOf, envs, options, (steps, env, at) => {
				const scene = chart(steps, env, at);
				const rows = drawnRows(scene);
				expect(rows).toEqual(firstThatFit(steps, rows.length));
				expect(counted(scene, steps)).toBe(true);
				expect(joinsAcrossGap(scene)).toBe(false);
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
