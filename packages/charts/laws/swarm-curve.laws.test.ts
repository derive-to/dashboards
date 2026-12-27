import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bandsOf, curveCount, sortedOf } from "../src/data/bands";
import {
	type Measure,
	renderSvg,
	type Scene,
	type SwarmPoint,
	swarmChart,
	type Value,
} from "../src/index";
import { envs, measures } from "./arbitraries";
import { holds } from "./histogram-bins";
import { of, stopsOf } from "./scene";
import { runsOf } from "./scene-data";
import { draw, type Given, optionsOf, swarms } from "./swarm-cases";

/**
 * A swarm with curves keeps what it draws without them: the same dots, medians, names, stops and
 * line under the plot, and the summary as it was with the curves' words after it; with the option
 * off the picture is the very same. A row has a curve exactly when it is drawn, has thirty values
 * or more, and the values do not all read alike. A row's curve passes through its own share of its
 * own values in each of the bands every row shares, from its first band with a share to its last,
 * scaled to its tallest, falls to its foot at both ends, and stays inside the plot. What is owed is worked out from the points given: the
 * rows and their values, and the bands, which are the shared bands (`bandsOf`, held to its own
 * rules in `bands.test.ts`) cut from every value at the plot's width. A row's share in a band is
 * counted here, apart from the chart.
 */

/** Fewer values than this have no curve: the kind's rule, stated here apart from `src`. */
const FEWEST = 30;

/** Up to four groups. */
const GROUPS = ["North", "South", "East", "West with a longer name"];

/** Values a group might have: bunched, spread, skewed, or a few at one value. */
const spreads = fc.constantFrom(
	(i: number) => 50 + ((i * 37) % 21) - 10,
	(i: number) => (i * 53) % 400,
	(i: number) => Math.round(1000 / (1 + (i % 29))),
	(i: number) => (i % 7 === 0 ? 12 : 12 + (i % 3)),
);

/** Points of one to four groups, each of a few to many values, so some rows have a curve and some do not. */
const curvy: fc.Arbitrary<SwarmPoint<Value>[]> = fc
	.array(fc.tuple(fc.integer({ min: 5, max: 140 }), spreads, fc.integer({ min: 0, max: 300 })), {
		minLength: 1,
		maxLength: 4,
	})
	.map((groups) =>
		groups.flatMap(([count, spread, shift], g) =>
			Array.from({ length: count }, (_v, i) => ({
				key: `g${String(g)}-${String(i)}`,
				label: `P${String(i)}`,
				value: spread(i) + shift,
				group: GROUPS[g] ?? "",
			})),
		),
	);

/** Swarms with any points, and swarms more often with rows that have curves. */
const cases = fc.oneof(
	{ weight: 1, arbitrary: swarms },
	{
		weight: 2,
		arbitrary: fc
			.record({ points: curvy, env: envs, measure: measures })
			.chain((made) =>
				swarms.map((given): Given => ({ ...given, ...made, sized: false, focus: [] })),
			),
	},
);

/** A generated swarm, drawn with curves. */
const curved = (given: Given) =>
	swarmChart(given.points, { ...optionsOf(given), curve: true }, given.env);

/** A scene with its curves taken out. */
const uncurved = (scene: Scene): Scene => ({
	...scene,
	nodes: scene.nodes.filter((node) => node.part !== "line" && node.part !== "wash"),
});

/** A row owed: its key (its group, or none) and the values it can draw. */
type Row = { key: string; values: number[] };

/** The rows of some points, each with the values it can draw: a point with an empty group is in no group. */
function rowsIn(points: readonly SwarmPoint<Value>[]): Row[] {
	const rows = new Map<string, number[]>();
	for (const point of points) {
		const { value } = point;
		if (value === null || !Number.isFinite(value)) continue;
		const key = point.group ?? "";
		rows.set(key, [...(rows.get(key) ?? []), value]);
	}
	return [...rows].map(([key, values]) => ({ key, values }));
}

/** Whether every value reads as one value in the measure's words: no shape, and no curve. */
const alike = (values: readonly number[], measure: Measure) =>
	values.length > 0 && measure.text(Math.min(...values)) === measure.text(Math.max(...values));

/** Whether every value a swarm can draw reads as one value: then no row has a curve. */
const flat = (given: Given) =>
	alike(
		rowsIn(given.points).flatMap((row) => row.values),
		given.measure,
	);

/** Whether a swarm drew every row, with room for them: what the curves are owed of. */
const whole = (scene: Scene) => stopsOf(scene).length > 0 && scene.left === undefined;

/** The places each row's line passes through, by its key. */
const linesIn = (scene: Scene) =>
	new Map(
		of(scene, "line", "path").map((line) => [
			line.key ?? "",
			runsOf(line.d).flatMap((run) => run.vertices),
		]),
	);

/**
 * Each curved row's shares as owed in the bands every row shares, cut from every value at the
 * plot's width, against where its line stands: the share at each band's middle, as a height
 * over its foot scaled to its tallest. The places that stand astray, by more than the tenth of
 * a pixel a path is written to.
 */
function sharesAstray(given: Given, scene: Scene) {
	const rows = rowsIn(given.points);
	const enough = rows.filter((row) => row.values.length >= FEWEST);
	const all = sortedOf(rows.flatMap((row) => row.values));
	const count = curveCount(
		all,
		enough.map((row) => sortedOf(row.values)),
	);
	const bands = bandsOf(all, {
		width: scene.plot.width,
		text: given.measure.text,
		whole: given.measure.whole,
		count,
	});
	const lines = linesIn(scene);
	return enough.flatMap((row) => {
		const passed = lines.get(row.key) ?? [];
		const shares = bands.map(
			(band, i) =>
				row.values.filter((v) => holds(band, v, i === bands.length - 1)).length / row.values.length,
		);
		const foot = passed[0]?.y ?? Number.NaN;
		const top = Math.min(...passed.map((point) => point.y));
		const peak = Math.max(...shares);
		// The curve runs from the row's first band with a share to its last: past them it has none.
		const held = shares.slice(
			shares.findIndex((share) => share > 0),
			shares.findLastIndex((share) => share > 0) + 1,
		);
		const owed = held.map((share) => foot - (share / peak) * (foot - top));
		const heights = passed.slice(1, -1).map((point) => point.y);
		const off =
			heights.length !== owed.length ||
			passed.at(-1)?.y !== foot ||
			owed.some((y, i) => !(Math.abs(y - (heights[i] ?? Number.NaN)) <= 0.11));
		return off ? [{ key: row.key, owed, heights }] : [];
	});
}

describe("a swarm with curves", () => {
	it("draws its dots, medians, names, stops and words as it does without", () => {
		fc.assert(
			fc.property(cases, (given) => {
				const off = draw(given);
				const on = curved(given);
				expect(uncurved(on)).toEqual({ ...off, summary: on.summary });
				expect(on.summary.startsWith(off.summary)).toBe(true);
			}),
			{ numRuns: 120 },
		);
	});

	it("with the option off is the very picture it is with none", () => {
		fc.assert(
			fc.property(cases, (given) => {
				const off = swarmChart(given.points, { ...optionsOf(given), curve: false }, given.env);
				expect(renderSvg(off)).toBe(renderSvg(draw(given)));
				expect(off.summary).toBe(draw(given).summary);
			}),
			{ numRuns: 80 },
		);
	});

	it("gives a row a curve exactly when it has thirty values or more that do not all read alike", () => {
		fc.assert(
			fc.property(cases, (given) => {
				const scene = curved(given);
				const rows = rowsIn(given.points);
				const owed =
					whole(scene) && !flat(given) ? rows.filter((r) => r.values.length >= FEWEST) : [];
				const drawn = [...linesIn(scene).keys()].toSorted();
				const few = new Set(rows.filter((r) => r.values.length < FEWEST).map((r) => r.key));
				const keys = owed.map((row) => row.key).toSorted();
				expect(drawn.filter((key) => few.has(key))).toEqual([]);
				// With rows left out, or no room, which curves are drawn is the rows' own law's to say.
				expect(whole(scene) ? drawn : keys).toEqual(keys);
			}),
			{ numRuns: 150 },
		);
	});

	it("passes each row's curve through its own shares, scaled to its tallest, down to its foot at both ends", () => {
		fc.assert(
			fc.property(cases, (given) => {
				const scene = curved(given);
				if (!whole(scene) || flat(given)) return;
				expect(sharesAstray(given, scene)).toEqual([]);
			}),
			{ numRuns: 150 },
		);
	});

	it("keeps every curve inside the plot", () => {
		fc.assert(
			fc.property(cases, (given) => {
				const scene = curved(given);
				const { plot } = scene;
				const outside = [...linesIn(scene).values()]
					.flat()
					.filter(
						(p) =>
							p.x < plot.x - 0.05 ||
							p.x > plot.x + plot.width + 0.05 ||
							p.y < plot.y - 0.05 ||
							p.y > plot.y + plot.height + 0.05,
					);
				expect(outside).toEqual([]);
			}),
			{ numRuns: 150 },
		);
	});
});
