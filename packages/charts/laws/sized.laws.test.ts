import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Env,
	keyOf,
	measure,
	type Scene,
	SURFACE,
	scatterChart,
	swarmChart,
	tableMeasure,
} from "../src/index";
import { areasOff, sizesOff } from "./scatter-sizes";
import { dots } from "./swarm-dots";

// The law of a sized dot, which a scatter and a swarm share: its area is in proportion to its
// size from zero up to the largest size, so a size four times another is drawn with four times
// its area, whatever the other sizes are. No dot is drawn smaller than the least radius, so the
// smallest sizes may share it. No size is capped: a cap draws a large size as large as a much
// smaller one, which misstates the data, while one very large size making the rest small is what
// the data says, and the key gives the values.

/** A size: whole or not, at zero or above, often alike. */
const size = fc.oneof(
	fc.integer({ min: 0, max: 5000 }),
	fc.double({ min: 0, max: 1e6, noNaN: true }),
	fc.constantFrom(0, 500, 5000),
);

/** A run of sizes from `least`, each the one before times its step: tiers of a price, far apart or close. */
function climbing(least: number, steps: readonly number[]): number[] {
	const run = [least];
	for (const step of steps) run.push((run.at(-1) ?? least) * step);
	return run;
}

/** A price ladder: a few tiers, each some times the one below, and accounts on each. */
const ladder = fc
	.tuple(
		fc.double({ min: 1, max: 1e4, noNaN: true }),
		fc.array(fc.double({ min: 1.5, max: 30, noNaN: true }), { minLength: 1, maxLength: 4 }),
		fc.integer({ min: 1, max: 5 }),
	)
	.map(([least, steps, each]) =>
		climbing(least, steps).flatMap((tier) => Array.from({ length: each }, () => tier)),
	);

/** Some sizes: any count, a price ladder, or a few with one far past the rest. */
const sizes = fc.oneof(
	fc.array(size, { minLength: 1, maxLength: 60 }),
	ladder,
	fc
		.tuple(fc.array(size, { minLength: 1, maxLength: 20 }), fc.double({ min: 10, max: 1e6 }))
		.map(([rest, by]) => [...rest, Math.max(1, ...rest) * by]),
);

/** Room enough for sized dots to be told apart. */
const env: Env = { width: 960, height: 420, measure: tableMeasure, locale: "en-US" };

/** Three plans' prices, and the gallery's plan middles: each tier more than four times the one below. */
const LADDERS = [
	[49, 199, 999],
	[600, 4200, 18_000],
	[49, 49, 49, 199, 199, 199, 999],
];

/** One point a size, spread across the values so they pile little. */
const pointsOf = (given: readonly number[]) =>
	given.map((one, i) => ({
		key: `p${String(i)}`,
		label: `P${String(i)}`,
		value: (i * 37) % 101,
		x: i,
		y: (i * 37) % 101,
		size: one,
	}));

/** The points as a swarm takes them: a scatter's x and y are no keys of a swarm's point. */
const swarmOf = (points: ReturnType<typeof pointsOf>) =>
	points.map(({ x: _x, y: _y, ...point }) => point);

/** Each filled dot of a swarm with its point's size, when the swarm says it is sized. */
function swarmSized(scene: Scene, points: ReturnType<typeof pointsOf>) {
	if (!scene.summary.includes("sized by")) return [];
	const byKey = new Map(points.map((p) => [keyOf(p), p.size]));
	return dots(scene).flatMap((d) => {
		const one = byKey.get(d.key ?? "");
		return one === undefined || d.fill === SURFACE ? [] : [{ size: one, r: d.r }];
	});
}

/** The least radius of a swarm's sized dot, as the laws state it. */
const LEAST = 2.5;

describe("law: a sized dot's area is in proportion to its size, from zero up to the largest", () => {
	it("in a swarm, for any sizes", () => {
		fc.assert(
			fc.property(sizes, (given) => {
				const points = pointsOf(given);
				const scene = swarmChart(
					swarmOf(points),
					{ measure: measure("Score"), size: measure("MRR") },
					env,
				);
				expect(areasOff(swarmSized(scene, points), LEAST)).toEqual([]);
			}),
			{ examples: LADDERS.map((one): [number[]] => [one]) },
		);
	});

	it("in a scatter, for any sizes", () => {
		fc.assert(
			fc.property(sizes, (given) => {
				const points = pointsOf(given);
				const scene = scatterChart(
					points,
					{ x: measure("Seats"), y: measure("Revenue"), size: measure("MRR") },
					env,
				);
				expect(sizesOff(scene, points)).toEqual([]);
			}),
			{ examples: LADDERS.map((one): [number[]] => [one]) },
		);
	});

	it("draws a price ladder's tiers at three sizes in both kinds", () => {
		const points = pointsOf([49, 199, 999]);
		const swarm = swarmChart(
			swarmOf(points),
			{ measure: measure("Score"), size: measure("MRR") },
			env,
		);
		const scatter = scatterChart(
			points,
			{ x: measure("Seats"), y: measure("Revenue"), size: measure("MRR") },
			env,
		);
		expect(new Set(dots(swarm).map((d) => d.r)).size).toBe(3);
		expect(new Set(dots(scatter).map((d) => d.r)).size).toBe(3);
	});
});
