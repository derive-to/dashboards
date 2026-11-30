import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { densityChart, type Reference, type SwarmPoint, type Value } from "../src/index";
import { envs, placeSlots, roomyEnvs, settled } from "./arbitraries";
import { densities, draw, type Given } from "./density-cases";
import {
	alike,
	bandsIn,
	countsOwed,
	crowding,
	curvedIn,
	curveOwed,
	curvesIn,
	fewOwed,
	fewSaid,
	filledIn,
	groupsIn,
	legendOwed,
	lineOf,
	type Owed,
	paintedOf,
	placeAcross,
	saidOf,
	topOwed,
	valuesIn,
} from "./density-reads";
import { noValueSaid, of, pastWords, stopsOf, texts } from "./scene";
import { offPaths, strays } from "./scene-data";
import { type Drawn, sceneLaws } from "./scene-laws";
import { paintsOff } from "./scene-reads";
import { firstFour } from "./whole-reads";

/**
 * A density chart keeps every law of a chart for any points (`density-cases.ts`): none, a few,
 * hundreds, values missing or NaN, huge, tiny or all alike, in no group, one or several, any
 * cut-offs, any header, any size. And its own: every value a curved group has is counted in
 * exactly one band, so its shares sum to one; a band's share as written is its count over its
 * group's count; a group has a curve exactly when it has thirty values or more that do not all
 * read alike; a curve passes through each band's share at the band's middle, falls to the foot
 * at the outer edges of the first and last band, and never bulges past the shares it passes
 * through; what a pointer is told stands on the curve; at most the three largest groups are
 * filled; each group wears its palette place in the order given; every median is drawn where it
 * stands, or none is; bands of whole things are whole and never narrower than one; and the
 * words count what the picture shows. A law that reads the bands back from the stops draws
 * under a measure that writes numbers as they are, in a picture with room for a plot
 * (`roomyEnvs`): a chart with no room draws no curve, and the law would hold of it with nothing
 * checked.
 */

/** A measure that writes numbers as they are, so a band's title reads back as its edges. */
const raw = { label: "Value", tick: String, text: String };

/** The raw measure, of whole things. */
const wholes = { ...raw, whole: true };

/** One group's values for the laws that read bands back: enough for a curve, or too few. */
const run = fc.oneof(
	{
		weight: 3,
		arbitrary: fc.array(fc.integer({ min: 0, max: 40 }), { minLength: 30, maxLength: 120 }),
	},
	{
		weight: 2,
		arbitrary: fc.array(fc.integer({ min: -2000, max: 9000 }), { minLength: 30, maxLength: 90 }),
	},
	{
		weight: 1,
		arbitrary: fc.array(fc.double({ min: 0, max: 1, noNaN: true }), {
			minLength: 30,
			maxLength: 60,
		}),
	},
	{
		weight: 2,
		arbitrary: fc.array(fc.integer({ min: 0, max: 40 }), { minLength: 1, maxLength: 29 }),
	},
	// Right at the least count for a curve, one under and one over.
	{
		weight: 2,
		arbitrary: fc
			.constantFrom(29, 30, 31)
			.chain((count) =>
				fc.array(fc.integer({ min: 0, max: 40 }), { minLength: count, maxLength: count }),
			),
	},
);

/** Names for the laws' groups, more than the palette has colours. */
const NAMES = ["Won", "Lost", "Trial", "Paused", "East", "West", "North", "South"];

/** Points in one to eight named groups, or one run in no group. */
const shaped: fc.Arbitrary<SwarmPoint<Value>[]> = fc
	.tuple(
		fc.oneof(
			{ weight: 5, arbitrary: fc.array(run, { minLength: 1, maxLength: 4 }) },
			{ weight: 1, arbitrary: fc.array(run, { minLength: 5, maxLength: 8 }) },
		),
		fc.boolean(),
	)
	.map(([runs, named]) =>
		runs.flatMap((values, g) =>
			values.map((value, i) => ({
				label: `P${String(g)}-${String(i)}`,
				value,
				...(named || runs.length > 1 ? { group: NAMES[g] ?? "" } : {}),
			})),
		),
	);

/** Cut-offs a host names, near the values and far past them. */
const cuts: fc.Arbitrary<Reference[]> = fc.array(
	fc.record({ value: fc.integer({ min: -3000, max: 20_000 }), label: fc.constantFrom("Goal", "") }),
	{ maxLength: 2 },
);

/** The cut-offs' values: each is owed a line. */
const levelsOf = (references: readonly Reference[]) => references.map((one) => one.value);

/** The middle of some values. */
function medianOf(values: readonly number[]): number {
	const sorted = values.toSorted((a, b) => a - b);
	const low = sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
	const high = sorted[Math.floor(sorted.length / 2)] ?? low;
	return low + (high - low) / 2;
}

/** Whether two places in pixels are the same, to a hundredth of a pixel. */
const near = (a: number, b: number) => Math.abs(a - b) <= 0.01;

/** Whether some places are the same as others, each to each in order. */
const alikePlaces = (a: readonly number[], b: readonly number[]) =>
	a.length === b.length && a.every((x, i) => near(x, b[i] ?? Number.NaN));

/** The points of a generated chart with every value that is not finite taken as missing. */
const settledOf = (given: Given): Given => ({
	...given,
	points: given.points.map((p) => ({ ...p, value: settled(p.value) })),
});

/** A density chart as the laws of every chart read it. */
const drawnOf = (given: Given): Drawn => ({
	env: given.env,
	draw: () => draw(given),
	settled: () => draw(settledOf(given)),
	some: valuesIn(groupsIn(given.points)).length > 0,
	valuesUnder: true,
});

/** What a curved group's stops must say, band by band, for its values: what is wrong with each. */
function miscounted(scene: ReturnType<typeof draw>, group: Owed): string[] {
	const bands = bandsIn(scene);
	const owed = countsOwed(group, bands);
	const total = group.values.length;
	const percent = (count: number) =>
		new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 20 }).format(
			count / total,
		);
	return saidOf(scene, group.key).flatMap((said, i) => {
		const count = owed[i] ?? Number.NaN;
		const exact = Number((said.share ?? "").replaceAll(/[<>%]/gu, "")) / 100;
		return [
			said.count === count
				? ""
				: `band ${String(i)} holds ${String(count)}, says ${String(said.count)}`,
			said.total === total ? "" : `band ${String(i)} says a total of ${String(said.total)}`,
			// The share is written to a few figures: within a tenth of itself of the count over the total.
			Math.abs(exact - count / total) <= 0.1 * (count / total) + 1e-12
				? ""
				: `band ${String(i)} says ${String(said.share)} for ${percent(count)}`,
		].filter((wrong) => wrong !== "");
	});
}

describe("a density chart", () => {
	sceneLaws(densities.map((given) => drawnOf(given)));

	it("draws a curve for exactly the groups of thirty values or more, none for values that all read alike, and fills the three largest at most", () => {
		fc.assert(
			fc.property(shaped, roomyEnvs, (points, env) => {
				const scene = densityChart(points, { measure: raw }, env);
				const curved = curvedIn(groupsIn(points), raw.text);
				expect(curvesIn(scene)).toEqual({
					lines: curved.map((group) => group.key),
					fills: filledIn(curved).map((group) => group.key),
				});
				// A pointer finds a band exactly when there is a curve to point at.
				expect(stopsOf(scene).length > 0).toBe(curved.length > 0);
			}),
		);
	});

	it("counts every value of a curved group in exactly one band, so its shares sum to one, and writes a band's share as its count over its group's count", () => {
		fc.assert(
			fc.property(shaped, cuts, roomyEnvs, (points, references, env) => {
				const scene = densityChart(points, { measure: raw, references }, env);
				const bands = bandsIn(scene);
				for (const group of curvedIn(groupsIn(points), raw.text)) {
					const counts = countsOwed(group, bands);
					expect(counts.reduce((sum, count) => sum + count, 0)).toBe(group.values.length);
					expect(miscounted(scene, group)).toEqual([]);
				}
			}),
		);
	});

	it("passes each curve through its group's share in each band at the band's middle, down to the foot at the outer edges of the first and last band, never bulging past the shares it passes through; and tells a pointer the very points the curve stands on", () => {
		fc.assert(
			fc.property(shaped, cuts, roomyEnvs, (points, references, env) => {
				const scene = densityChart(points, { measure: raw, references }, env);
				const bands = bandsIn(scene);
				const curved = curvedIn(groupsIn(points), raw.text);
				const at = { bands, levels: levelsOf(references), top: topOwed(curved, bands) };
				for (const group of curved) {
					const owed = curveOwed(scene, group, at);
					const ds = [lineOf(scene, group.key)?.d ?? ""];
					expect(offPaths(owed, { ds })).toEqual([]);
					expect(strays(ds, owed, "smooth")).toEqual([]);
					const told = saidOf(scene, group.key).flatMap((said) => said.at ?? []);
					expect(told).toHaveLength(bands.length);
					expect(offPaths(told, { ds })).toEqual([]);
				}
			}),
		);
	});

	it("draws a filled curve's fill under its own line: through the same shares, in the same colour", () => {
		fc.assert(
			fc.property(shaped, roomyEnvs, (points, env) => {
				const scene = densityChart(points, { measure: raw }, env);
				const bands = bandsIn(scene);
				const curved = curvedIn(groupsIn(points), raw.text);
				const at = { bands, levels: [], top: topOwed(curved, bands) };
				for (const fill of of(scene, "wash", "path")) {
					const group = curved.find((one) => one.key === fill.key);
					expect(group).toBeDefined();
					expect(fill.fill).toBe(lineOf(scene, fill.key ?? "")?.stroke);
					const owed = group === undefined ? [] : curveOwed(scene, group, at);
					expect(offPaths(owed, { ds: [fill.d] })).toEqual([]);
				}
			}),
		);
	});

	it("paints each group in its palette place in the order given, counted on from the chart's slot, grey past the palette and for points in no group among groups; on its curve, its fill, its legend and its tooltip", () => {
		fc.assert(
			fc.property(
				densities,
				fc.option(placeSlots, { nil: undefined }),
				roomyEnvs,
				(given, slot, env) => {
					const scene = draw({ ...given, slot, env });
					expect(paintsOff(scene, paintedOf(groupsIn(given.points), slot ?? 0))).toEqual([]);
				},
			),
		);
	});

	it("draws every cut-off where its value stands on the bands' run, and every group's median where it stands or no median at all, each median then named", () => {
		fc.assert(
			fc.property(shaped, cuts, roomyEnvs, (points, references, env) => {
				const scene = densityChart(points, { measure: raw, references }, env);
				const groups = groupsIn(points);
				const lines = of(scene, "reference", "line")
					.map((line) => line.x1)
					.toSorted((a, b) => a - b);
				const levels = levelsOf(references);
				const medians = groups.map((group) => medianOf(group.values));
				expect([levels.length, levels.length + medians.length]).toContain(lines.length);
				const named = lines.length > levels.length;
				expect(texts(scene, "reference").length).toBeGreaterThanOrEqual(named ? medians.length : 0);
				// Values that all read alike stand in the middle of a run made for them alone.
				if (alike(groups, raw.text) || bandsIn(scene).length === 0) return;
				const across = placeAcross(scene, bandsIn(scene), levels);
				const owed = [...levels, ...(named ? medians : [])].map((v) => across(v));
				expect(
					alikePlaces(
						lines,
						owed.toSorted((a, b) => a - b),
					),
				).toBe(true);
			}),
		);
	});

	it("cuts whole things into bands on whole numbers, none narrower than one", () => {
		fc.assert(
			fc.property(
				fc.array(fc.array(fc.integer({ min: -20, max: 300 }), { minLength: 30, maxLength: 90 }), {
					minLength: 1,
					maxLength: 3,
				}),
				roomyEnvs,
				(runs, env) => {
					const points = runs.flatMap((values, g) =>
						values.map((value, i) => ({ label: `P${String(i)}`, value, group: NAMES[g] ?? "" })),
					);
					const bands = bandsIn(densityChart(points, { measure: wholes }, env));
					const edges = bands.flatMap((band) => [band.from, band.to]);
					expect(edges.filter((edge) => !Number.isInteger(edge))).toEqual([]);
					expect(bands.filter((band) => band.to - band.from < 1)).toEqual([]);
				},
			),
		);
	});

	it("names in its legend the groups that have a curve, each with its count, first to last as far as it has room; says which groups have too few values for one, how many points had no value, and that most values fall in one band exactly when nine tenths do", () => {
		fc.assert(
			fc.property(shaped, fc.integer({ min: 0, max: 3 }), roomyEnvs, (shapedPoints, gaps, env) => {
				const missing = Array.from({ length: gaps }, (_v, i) => ({
					label: `none ${String(i)}`,
					value: i % 2 === 0 ? null : Number.NaN,
					group: "Won",
				}));
				const points = [...shapedPoints, ...missing];
				const scene = densityChart(points, { measure: raw }, env);
				const groups = groupsIn(points);
				const curved = curvedIn(groups, raw.text);
				const legend = texts(scene, "legend");
				const owed = legendOwed(groups.some((group) => group.named) ? curved : []);
				expect(legend.length).toBeLessThanOrEqual(owed.length);
				expect(
					legend.filter((text, i) => {
						const one = owed[i];
						return one === undefined || !text.startsWith(one.starts) || !text.endsWith(one.ends);
					}),
				).toEqual([]);
				expect(noValueSaid(scene.summary, "point")).toBe(gaps);
				const few = fewOwed(groups);
				const named = groups.some((group) => group.named);
				expect(fewSaid(scene.summary)).toBe(
					few.length === 0 || alike(groups, raw.text)
						? undefined
						: named
							? firstFour(few)
							: `${String(valuesIn(groups).length)} ${valuesIn(groups).length === 1 ? "point" : "points"}`,
				);
				const crowd = crowding(scene, groups, bandsIn(scene));
				expect(crowd.said).toBe(crowd.owed);
			}),
		);
	});

	it("draws the same picture at a size whatever sizes the same points were drawn at before", () => {
		fc.assert(
			fc.property(densities, envs, (given, before) => {
				const fresh = draw({ ...given, points: given.points.map((p) => ({ ...p })) });
				draw({ ...given, env: before });
				expect(JSON.stringify(draw(given))).toBe(JSON.stringify(fresh));
			}),
		);
	});

	it("draws something past its words whenever it has a value and the room: a curve, or a median", () => {
		fc.assert(
			fc.property(shaped, roomyEnvs, (points, env) => {
				const scene = densityChart(points, { measure: raw }, env);
				expect(pastWords(scene).length).toBeGreaterThan(0);
				expect(
					of(scene, "reference", "line").length + of(scene, "line", "path").length,
				).toBeGreaterThan(0);
			}),
		);
	});
});
