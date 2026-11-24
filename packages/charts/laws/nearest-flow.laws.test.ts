import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Env,
	type FlowData,
	flowChart,
	measure,
	nearestStop,
	type Scene,
	tableMeasure,
	type Value,
} from "../src/index";
import { roomyEnvs } from "./arbitraries";
import { flowsGiven } from "./flow-cases";
import { type Bounds, of, textBounds } from "./scene";

/**
 * What a pointer finds on a flow: a node anywhere on its painted bar and anywhere on its label's
 * own text; a ribbon anywhere else inside it. So the empty room above and below a label, which
 * a ribbon fills, is the ribbon's, and a pointer on a ribbon two pixels thick or more finds that
 * ribbon wherever no label is written over it.
 */

const visits = measure("Visits");

/** Links from one start to many ends: two stages whose ribbons fan out and never cross. */
const fannedOut = fc
	.array(fc.integer({ min: 1, max: 90_000 }), { minLength: 1, maxLength: 12 })
	.map((values) => values.map((value, i) => ({ from: "start", to: `end ${String(i)}`, value })));

/** Links from many starts to one end, then on from it: ribbons that fan in, and one that leaves. */
const fannedIn = fc
	.tuple(
		fc.array(fc.integer({ min: 1, max: 90_000 }), { minLength: 1, maxLength: 8 }),
		fc.integer({ min: 1, max: 90_000 }),
	)
	.map(([values, on]) => [
		...values.map((value, i) => ({ from: `start ${String(i)}`, to: "middle", value })),
		{ from: "middle", to: "end", value: on },
	]);

/** Shares of a box's width and height: where in a mark a pointer is put. */
const within = fc.array(
	fc.record({
		u: fc.double({ min: 0.02, max: 0.98, noNaN: true }),
		v: fc.double({ min: 0.02, max: 0.98, noNaN: true }),
	}),
	{ minLength: 1, maxLength: 4 },
);

/** How near a box's edge a point may be and still be on it: a millionth of a pixel, the house's rule. */
const EDGE = 1e-6;

/** Whether a box holds a point, its edges included to a millionth of a pixel, as a band does. */
const inside = (box: Bounds, x: number, y: number) =>
	x >= box.left - EDGE && x <= box.right + EDGE && y >= box.top - EDGE && y <= box.bottom + EDGE;

/** How much taller than its size a line of a label is, as a browser finds a text: 3 pixels. */
const LEADING = 3;

/** The box of each node's label, as drawn: as wide as its text, and a line of it tall. */
const labelBoxes = (scene: Scene, env: Env) =>
	of(scene, "name", "text").map((text) => {
		const box = textBounds(text, env.measure);
		return {
			key: text.key,
			box: { ...box, top: box.top - LEADING / 2, bottom: box.bottom + LEADING / 2 },
		};
	});

/** A point a share `t` along a cubic curve from `p0` to `p3` with handles `p1` and `p2`. */
const curveAt = (t: number, p0: number, p1: number, p2: number, p3: number) =>
	(1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3 * p3;

/** The least thickness of a ribbon a pointer is put on: two pixels. */
const THICK = 2;

/** How far along a ribbon a pointer is put: near each end, a quarter in, and halfway. */
const ALONG = [0.05, 0.15, 0.25, 0.5, 0.85];

/** How far down a ribbon's thickness a pointer is put, from its top curve to its bottom one. */
const DOWN = [0.1, 0.5, 0.9];

/** A key and where a pointer put on it found something else. */
const lost = (key: unknown, x: number, y: number, found: unknown) =>
	`${String(key)} at ${String(x)},${String(y)} finds ${String(found)}`;

/**
 * Every ribbon a pointer does not find it on, put inside it along its length and down its
 * thickness, read off its path; a place where a label is written is the label's node's.
 */
function ribbonsMissed(scene: Scene, env: Env): string[] {
	const hover = scene.hover ?? { snap: "nearest" as const, stops: [] };
	const labels = labelBoxes(scene, env);
	return of(scene, "link", "path").flatMap((ribbon) => {
		// The path runs M a,top0 C mid,top0 mid,top1 b,top1 L b,low1 C mid,low1 mid,low0 a,low0 Z.
		const [a = 0, top0 = 0, mid = 0, , , top1 = 0, b = 0, , , low1 = 0, , , , low0 = 0] = [
			...ribbon.d.matchAll(/-?[\d.]+/gu),
		].map((m) => Number(m[0]));
		// A ribbon thinner than a pointer's place is found by its centre, as any stop is.
		if (Math.min(low0 - top0, low1 - top1) < THICK) return [];
		return ALONG.flatMap((t) =>
			DOWN.flatMap((d) => {
				const x = curveAt(t, a, mid, mid, b);
				const top = curveAt(t, top0, top0, top1, top1);
				const y = top + d * (curveAt(t, low0, low0, low1, low1) - top);
				if (labels.some((label) => inside(label.box, x, y))) return [];
				const found = nearestStop(hover, x, y)?.key;
				return found === ribbon.key ? [] : [lost(ribbon.key, x, y, found)];
			}),
		);
	});
}

/** Every node a pointer on its bar, or on its label, does not find. */
function nodesMissed(
	scene: Scene,
	env: Env,
	places: readonly { u: number; v: number }[],
): string[] {
	const hover = scene.hover ?? { snap: "nearest" as const, stops: [] };
	const boxes = [
		...of(scene, "bar", "rect").map((bar) => ({
			key: bar.key,
			box: { left: bar.x, top: bar.y, right: bar.x + bar.width, bottom: bar.y + bar.height },
		})),
		...labelBoxes(scene, env),
	];
	return boxes.flatMap(({ key, box }) =>
		places.flatMap(({ u, v }) => {
			const x = box.left + u * (box.right - box.left);
			const y = box.top + v * (box.bottom - box.top);
			const found = nearestStop(hover, x, y)?.key;
			return found === key ? [] : [lost(key, x, y, found)];
		}),
	);
}

const draw = (links: FlowData<Value>["links"], env: Env) =>
	flowChart({ links }, { measure: visits }, env);

describe("a pointer on a flow", () => {
	it("finds the ribbon it is on, two pixels thick or more, wherever no label is written", () => {
		fc.assert(
			fc.property(fc.oneof(fannedOut, fannedIn), roomyEnvs, (links, env) => {
				expect(ribbonsMissed(draw(links, env), env)).toEqual([]);
			}),
			// Found by a fresh seed: a pointer on the top edge of the start's label, a ribbon under it.
			{
				examples: [
					[
						[1262, 515, 1179].map((value, i) => ({ from: "start", to: `end ${String(i)}`, value })),
						{ width: 240, height: 275, measure: tableMeasure, locale: "en-US" },
					],
				],
			},
		);
	});

	it("finds a node on its painted bar and on its label", () => {
		fc.assert(
			fc.property(flowsGiven, roomyEnvs, within, (flow, env, places) => {
				expect(nodesMissed(flowChart(flow, { measure: visits }, env), env, places)).toEqual([]);
			}),
		);
	});
});
