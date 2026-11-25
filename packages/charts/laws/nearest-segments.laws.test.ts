import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	measure,
	nearestItem,
	nearestStop,
	pairKey,
	type Scene,
	type StackArrange,
	stackChart,
} from "../src/index";
import { roomyEnvs } from "./arbitraries";
import { of } from "./scene";

/**
 * A pointer on a stack's segment, or on a part's own bar side by side, finds its row's stop
 * and, in it, that part's value: the one a click there opens, and the one a tooltip leads with,
 * however thin the segment beside it.
 */

/** Places on a segment: shares of its width and height. */
const onSegment = fc.array(
	fc.record({
		u: fc.double({ min: 0.05, max: 0.95, noNaN: true }),
		v: fc.double({ min: 0.05, max: 0.95, noNaN: true }),
	}),
	{ minLength: 1, maxLength: 3 },
);

/** Rows of values for three parts, some large and some small, some missing. */
const stacks = fc
	.array(
		fc.array(
			fc.option(fc.oneof(fc.integer({ min: 1, max: 30 }), fc.integer({ min: 500, max: 9000 })), {
				nil: null,
				freq: 6,
			}),
			{ minLength: 3, maxLength: 3 },
		),
		{ minLength: 1, maxLength: 8 },
	)
	.map((values) => ({
		rows: values.map((_v, r) => ({ key: `r${String(r)}`, label: `Row ${String(r)}` })),
		parts: ["New", "Kept", "Lost"].map((label) => ({ key: label.toLowerCase(), label })),
		values,
	}));

const arranges = fc.constantFrom<StackArrange>("stacked", "share", "grouped");

/** Every segment a pointer on it does not find, in its row's stop and as that stop's item. */
function segmentsMissed(scene: Scene, places: readonly { u: number; v: number }[]): string[] {
	const hover = scene.hover ?? { snap: "y" as const, stops: [] };
	return of(scene, "bar", "rect").flatMap((bar) =>
		places.flatMap(({ u, v }) => {
			const at = { x: bar.x + u * bar.width, y: bar.y + v * bar.height };
			const stop = nearestStop(hover, at.x, at.y);
			const item = nearestItem(stop?.items ?? [], at);
			const found = pairKey(item?.key ?? "", stop?.key ?? "");
			return found === bar.key ? [] : [`${String(bar.key)} finds ${found}`];
		}),
	);
}

describe("a pointer on a stack's segment", () => {
	it("finds its row, and in it that part's value, in every arrangement", () => {
		fc.assert(
			fc.property(stacks, roomyEnvs, arranges, onSegment, (data, env, arrange, places) => {
				const scene = stackChart(data, { measure: measure("Sessions"), arrange }, env);
				expect(segmentsMissed(scene, places)).toEqual([]);
			}),
		);
	});
});
