import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Env,
	measure,
	nearestStop,
	type Scene,
	type SwarmPoint,
	swarmChart,
} from "../src/index";
import { roomyEnvs } from "./arbitraries";
import { of } from "./scene";

/**
 * A dot that is its own thing is found anywhere on it, whatever other dot's centre is nearer: a
 * pointer on a swarm's dot finds that dot, its large dots beside small ones too, where a point
 * near a large dot's edge lies nearer a small neighbour's centre than its own.
 */

/** Places on a dot: how far out from its centre, as a share of its radius, and which way. */
const onDot = fc.array(
	fc.record({
		out: fc.double({ min: 0, max: 0.95, noNaN: true }),
		turn: fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
	}),
	{ minLength: 1, maxLength: 4 },
);

/** Points of a swarm, each its own key, some sized wide apart, in a few groups or none. */
const swarmed = fc
	.array(
		fc.record({
			// A narrow span of values piles the dots, so large dots stand beside small ones.
			value: fc.integer({ min: 0, max: 12 }),
			size: fc.option(fc.integer({ min: 1, max: 5000 }), { nil: undefined }),
			group: fc.constantFrom(undefined, "Pro", "Team"),
		}),
		{ minLength: 1, maxLength: 60 },
	)
	.map((points) =>
		points.map((p, i) => ({
			key: `p${String(i)}`,
			label: `P${String(i)}`,
			value: p.value,
			...(p.size === undefined ? {} : { size: p.size }),
			...(p.group === undefined ? {} : { group: p.group }),
		})),
	);

const score = measure("Score");

/** Every dot a pointer on it does not find, put at some places on it. */
function dotsMissed(scene: Scene, places: readonly { out: number; turn: number }[]): string[] {
	const hover = scene.hover ?? { snap: "nearest" as const, stops: [] };
	return of(scene, "dot", "circle").flatMap((dot) =>
		places.flatMap(({ out, turn }) => {
			const x = dot.cx + out * dot.r * Math.cos(turn);
			const y = dot.cy + out * dot.r * Math.sin(turn);
			const found = nearestStop(hover, x, y)?.key;
			return found === dot.key
				? []
				: [`${String(dot.key)} at ${String(x)},${String(y)} finds ${String(found)}`];
		}),
	);
}

/** A swarm of the points, sized by their sizes, or with none: sizes with no measure to draw them by are refused. */
function swarmOf(points: readonly SwarmPoint[], at: { sized: boolean; env: Env }): Scene {
	if (at.sized) return swarmChart(points, { measure: score, size: score }, at.env);
	const unsized = points.map(({ size: _size, ...rest }) => rest);
	return swarmChart(unsized, { measure: score }, at.env);
}

describe("a pointer on a dot", () => {
	it("finds the swarm's dot it is on, sized or not", () => {
		fc.assert(
			fc.property(swarmed, roomyEnvs, fc.boolean(), onDot, (points, env, sized, places) => {
				const scene = swarmOf(points, { sized, env });
				expect(dotsMissed(scene, places)).toEqual([]);
			}),
		);
	});
});
