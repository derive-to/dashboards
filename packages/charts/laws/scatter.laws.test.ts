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
import { type ScatterOptions, type ScatterPoint, scatterChart } from "../src/kinds/scatter";
import { covers, overlaps } from "../src/layout/place-labels";
import { allBounds, numbersIn } from "./scene";

/**
 * Whatever the points and whatever the room, a scatter is a picture a reader can trust: every
 * mark is inside it, every number is a number, the same points draw the same picture, a
 * pointer finds every dot, no name covers a dot, no two words overlap, and a larger size is
 * never drawn as a smaller dot.
 */
const point: fc.Arbitrary<ScatterPoint> = fc
	.record({
		label: fc.string({ minLength: 1, maxLength: 24 }),
		x: fc.integer({ min: -2000, max: 90_000 }),
		y: fc.integer({ min: -2000, max: 90_000 }),
		size: fc.option(fc.integer({ min: 0, max: 50_000 }), { nil: undefined }),
		group: fc.option(fc.constantFrom("Starter", "Team", "Enterprise with a long name"), {
			nil: undefined,
		}),
	})
	.map(({ size, group, ...rest }) => ({
		...rest,
		...(size === undefined ? {} : { size }),
		...(group === undefined ? {} : { group }),
	}));
const points = fc.array(point, { maxLength: 60 });

const reference = fc.record({
	value: fc.integer({ min: -2000, max: 90_000 }),
	label: fc.constantFrom("Median", "Average"),
});
const options: fc.Arbitrary<ScatterOptions> = fc
	.record({
		header: fc.boolean(),
		sized: fc.boolean(),
		label: fc.constantFrom("notable" as const, "all" as const),
		xs: fc.array(reference, { maxLength: 2 }),
		ys: fc.array(reference, { maxLength: 2 }),
	})
	.map((given) => ({
		...(given.header
			? {
					title: "A title long enough that a narrow chart must cut it short",
					subtitle: "And what it shows",
				}
			: {}),
		x: measure("Seats", { whole: true }),
		y: measure("Revenue", { currency: "USD" }),
		...(given.sized ? { size: measure("Tickets", { whole: true }) } : {}),
		label: given.label,
		references: { x: given.xs, y: given.ys },
	}));

const envs: fc.Arbitrary<Env> = fc
	.record({
		width: fc.integer({ min: 240, max: 1000 }),
		height: fc.integer({ min: 160, max: 520 }),
	})
	.map((size) => ({ ...size, measure: tableMeasure, locale: "en-US" }));

const ofKind = <K extends SceneNode["kind"]>(scene: Scene, kind: K, part?: string) =>
	scene.nodes.filter(
		(n): n is Extract<SceneNode, { kind: K }> =>
			n.kind === kind && (part === undefined || n.part === part),
	);

/** A text's box as a scene's bounds give it, in the place-labels shape. */
const boxOf = (scene: Scene, node: SceneNode) => {
	const [b] = allBounds({ ...scene, nodes: [node] }, tableMeasure);
	return b === undefined
		? { x: 0, y: 0, width: 0, height: 0 }
		: { x: b.left, y: b.top, width: b.right - b.left, height: b.bottom - b.top };
};

/** Each sized point's size and the radius its dot was drawn with. */
const sizedDots = (scene: Scene, given: readonly ScatterPoint[]) => {
	const radius = new Map(ofKind(scene, "circle", "dot").map((d) => [d.key, d.r]));
	return given.flatMap((p, i) =>
		p.size === undefined ? [] : [{ size: p.size, r: radius.get(String(i)) ?? 0 }],
	);
};

/** Whether every larger size has a dot at least as wide as every smaller one. */
const growsWithSize = (dots: readonly { size: number; r: number }[]) =>
	dots.every((a) => dots.every((b) => a.size >= b.size || a.r <= b.r));

describe("a scatter", () => {
	it("draws every mark inside the picture", () => {
		fc.assert(
			fc.property(points, options, envs, (given, how, env) => {
				for (const box of allBounds(scatterChart(given, how, env), env.measure)) {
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
			fc.property(points, options, envs, (given, how, env) => {
				const scene = scatterChart(given, how, env);
				expect(numbersIn(scene).every((n) => Number.isFinite(n))).toBe(true);
				expect(renderSvg(scene)).not.toMatch(/NaN|undefined|Infinity/u);
			}),
		);
	});

	it("draws the same picture from the same points, and says what it shows", () => {
		fc.assert(
			fc.property(points, options, envs, (given, how, env) => {
				const scene = scatterChart(given, how, env);
				expect(JSON.stringify(scatterChart(given, how, env))).toBe(JSON.stringify(scene));
				expect(scene.summary.length).toBeGreaterThan(0);
			}),
		);
	});

	it("gives a pointer one stop for every dot", () => {
		fc.assert(
			fc.property(points, options, envs, (given, how, env) => {
				const scene = scatterChart(given, how, env);
				expect(scene.hover?.stops).toHaveLength(given.length);
				expect(ofKind(scene, "circle", "dot")).toHaveLength(given.length);
			}),
		);
	});

	it("never lets a dot's name cover a dot, or two words overlap", () => {
		fc.assert(
			fc.property(points, options, envs, (given, how, env) => {
				const scene = scatterChart(given, how, env);
				const dots = ofKind(scene, "circle", "dot").map((d) => ({ x: d.cx, y: d.cy, r: d.r }));
				for (const name of ofKind(scene, "text", "point-label"))
					for (const dot of dots) expect(covers(boxOf(scene, name), dot)).toBe(false);
				const words = ofKind(scene, "text").map((t) => boxOf(scene, t));
				for (const [i, a] of words.entries())
					for (const b of words.slice(i + 1)) expect(overlaps(a, b, -0.5)).toBe(false);
			}),
		);
	});

	it("never draws a larger size as a smaller dot", () => {
		fc.assert(
			fc.property(points, envs, (given, env) => {
				const how = { x: measure("X"), y: measure("Y"), size: measure("Size") };
				const scene = scatterChart(given, how, env);
				expect(growsWithSize(sizedDots(scene, given))).toBe(true);
			}),
		);
	});
});
