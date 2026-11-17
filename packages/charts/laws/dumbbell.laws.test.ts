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
import { type DumbbellOptions, type DumbbellRow, dumbbellChart } from "../src/kinds/dumbbell";
import { overlaps } from "../src/layout/place-labels";
import { allBounds, numbersIn, sizes } from "./scene";

/**
 * Whatever the rows and whatever the room, a dumbbell is a picture a reader can trust: every
 * mark is inside it, every number is a number, the same rows draw the same picture, no two
 * words overlap, a pointer finds every row drawn, a bar is drawn only between two ends, and a
 * bar is the good colour exactly when the change went the way the measure wants. A value that
 * is not finite is a missing value, the rows drawn are the first that fit and the rest are
 * counted, and wide numbers never squeeze the plot under its least width.
 */
const end = fc.oneof(
	{ weight: 8, arbitrary: fc.integer({ min: -2000, max: 90_000 }) },
	{ weight: 1, arbitrary: fc.double({ min: -1e12, max: 1e12, noNaN: true }) },
	{
		weight: 1,
		arbitrary: fc
			.tuple(fc.boolean(), fc.double({ min: 1e-6, max: 1e-3, noNaN: true }))
			.map(([below, size]) => (below ? -size : size)),
	},
	{ weight: 2, arbitrary: fc.constant(null) },
	{
		weight: 1,
		arbitrary: fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
	},
);
const rowOf = fc.record({ label: fc.string({ minLength: 1, maxLength: 28 }), from: end, to: end });
const rows: fc.Arbitrary<DumbbellRow[]> = fc.oneof(
	{ weight: 4, arbitrary: fc.uniqueArray(rowOf, { maxLength: 16, selector: (r) => r.label }) },
	{ weight: 1, arbitrary: fc.uniqueArray(rowOf, { maxLength: 200, selector: (r) => r.label }) },
);

const options: fc.Arbitrary<DumbbellOptions> = fc
	.record({
		header: fc.boolean(),
		source: fc.boolean(),
		better: fc.option(fc.constantFrom("up" as const, "down" as const), { nil: undefined }),
		sort: fc.constantFrom("to" as const, "change" as const, "given" as const),
	})
	.map((given) => ({
		...(given.header
			? {
					title: "A title long enough that a narrow chart must cut it short",
					subtitle: "And what it shows",
				}
			: {}),
		...(given.source ? { source: "Source: billing" } : {}),
		measure: measure("Revenue", {
			currency: "USD",
			...(given.better === undefined ? {} : { better: given.better }),
		}),
		fromLabel: "Last year",
		toLabel: "This year",
		sort: given.sort,
	}));

const envs: fc.Arbitrary<Env> = fc
	.record({
		width: fc.integer({ min: 120, max: 1600 }),
		height: fc.integer({ min: 80, max: 900 }),
	})
	.map((size) => ({ ...size, measure: tableMeasure, locale: "en-US" }));

/** Every text's box in a scene. */
const wordBoxes = (scene: Scene) =>
	allBounds({ ...scene, nodes: scene.nodes.filter((n) => n.kind === "text") }, tableMeasure).map(
		(b) => ({
			x: b.left,
			y: b.top,
			width: b.right - b.left,
			height: b.bottom - b.top,
		}),
	);

/** The colour each row drawn should wear, by the measure's better way, in drawing order. */
const expected = (
	scene: Scene,
	given: readonly DumbbellRow[],
	better: DumbbellOptions["measure"]["better"],
) =>
	scene.nodes
		.filter((n): n is Extract<SceneNode, { kind: "rect" }> => n.kind === "rect" && n.part === "bar")
		.map((bar) => {
			const row = given.find(
				(r) => r.label === bar.key && r.from !== null && r.to !== null && r.from !== r.to,
			);
			const up = (row?.to ?? 0) > (row?.from ?? 0);
			const good = better === undefined ? undefined : up === (better === "up");
			return { got: bar.fill, row: row === undefined, good };
		});

/** Whether every bar's colour says what its change was: good, bad, or the one hue with no better way. */
const coloured = (
	scene: Scene,
	given: readonly DumbbellRow[],
	better: DumbbellOptions["measure"]["better"],
) =>
	expected(scene, given, better).every(
		(bar) =>
			bar.row ||
			(bar.good === undefined && bar.got === "--dd-series-1") ||
			(bar.good === true && bar.got === "--dd-good") ||
			(bar.good === false && bar.got === "--dd-danger"),
	);

/** How many bars a scene draws. */
const bars = (scene: Scene) => scene.nodes.filter((n) => n.part === "bar").length;

/** How many of the rows a pointer finds have both ends. */
const withBoth = (scene: Scene, given: readonly DumbbellRow[]) =>
	(scene.hover?.stops ?? []).filter((stop) =>
		missing(given).some((r) => r.label === stop.title && r.from !== null && r.to !== null),
	).length;

/** How many rows are named in the picture. */
const named = (scene: Scene) => scene.nodes.filter((n) => n.part === "name").length;

/** A value as the chart must read it: one that is not finite is missing. */
const clean = (v: number | null) => (v === null || !Number.isFinite(v) ? null : v);

/** The rows with every value that is not finite written as a missing one. */
const missing = (given: readonly DumbbellRow[]) =>
	given.map((r) => ({ label: r.label, from: clean(r.from), to: clean(r.to) }));

/** The texts of a part. */
const texts = (scene: Scene, part: string) =>
	scene.nodes.flatMap((n) => (n.kind === "text" && n.part === part ? [n] : []));

/** Whether the rows left out are counted in words, under every row drawn, and in the summary. */
function counted(scene: Scene, given: readonly DumbbellRow[]): boolean {
	const shown = (scene.hover?.stops ?? []).length;
	const hidden = given.length - shown;
	const more = texts(scene, "more");
	if (hidden === 0) return more.length === 0;
	const summary = scene.summary.includes(`${String(shown)} of ${String(given.length)} shown`);
	// A picture with no room for a row has none for the line either; the summary still counts.
	if (shown === 0 && more.length === 0) return summary;
	const under = texts(scene, "name").every((n) => n.y < (more[0]?.y ?? 0));
	const said = more.length === 1 && more[0]?.text === `and ${String(hidden)} more`;
	return (
		under && said && scene.summary.includes(`${String(shown)} of ${String(given.length)} shown`)
	);
}

describe("a dumbbell", () => {
	it("draws every mark inside the picture", () => {
		fc.assert(
			fc.property(rows, options, envs, (given, how, env) => {
				const scene = dumbbellChart(given, how, env);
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

	it("keeps the plot at least 40 pixels wide, leaving numbers out first", () => {
		fc.assert(
			fc.property(rows, options, envs, (given, how, env) => {
				const { plot } = dumbbellChart(given, how, env);
				expect(plot.width).toBeGreaterThanOrEqual(40);
				expect(plot.x + plot.width).toBeLessThanOrEqual(env.width);
			}),
		);
	});

	it("draws a value that is not finite as a missing value", () => {
		fc.assert(
			fc.property(rows, options, envs, (given, how, env) => {
				expect(JSON.stringify(dumbbellChart(given, how, env))).toBe(
					JSON.stringify(dumbbellChart(missing(given), how, env)),
				);
			}),
		);
	});

	it("draws the rows that fit and counts the rest under them", () => {
		fc.assert(
			fc.property(rows, options, envs, (given, how, env) => {
				expect(counted(dumbbellChart(given, how, env), given)).toBe(true);
			}),
		);
	});

	it("holds no number that is not a number, in the scene or in its SVG", () => {
		fc.assert(
			fc.property(rows, options, envs, (given, how, env) => {
				const scene = dumbbellChart(given, how, env);
				expect(numbersIn(scene).every((n) => Number.isFinite(n))).toBe(true);
				expect(renderSvg(scene)).not.toMatch(/NaN|undefined|Infinity/u);
			}),
		);
	});

	it("draws the same picture from the same rows, and says what it shows", () => {
		fc.assert(
			fc.property(rows, options, envs, (given, how, env) => {
				const scene = dumbbellChart(given, how, env);
				expect(JSON.stringify(dumbbellChart(given, how, env))).toBe(JSON.stringify(scene));
				expect(scene.summary.length).toBeGreaterThan(0);
			}),
		);
	});

	it("never lets two words overlap", () => {
		fc.assert(
			fc.property(rows, options, envs, (given, how, env) => {
				const words = wordBoxes(dumbbellChart(given, how, env));
				for (const [i, a] of words.entries())
					for (const b of words.slice(i + 1)) expect(overlaps(a, b, -0.5)).toBe(false);
			}),
		);
	});

	it("draws a bar only between two ends, and one stop for each row drawn", () => {
		fc.assert(
			fc.property(rows, options, envs, (given, how, env) => {
				const scene = dumbbellChart(given, how, env);
				expect(scene.hover?.stops).toHaveLength(named(scene));
				expect(bars(scene)).toBe(withBoth(scene, given));
			}),
		);
	});

	it("colours a bar good exactly when the change went the measure's way", () => {
		fc.assert(
			fc.property(rows, options, envs, (given, how, env) => {
				expect(coloured(dumbbellChart(given, how, env), given, how.measure.better)).toBe(true);
			}),
		);
	});
});
