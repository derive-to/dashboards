import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type HistogramOptions, histogramChart, type Value } from "../src/index";
import {
	anySlots,
	envs,
	headers,
	measures,
	numbers,
	references,
	roomyEnvs,
	settled,
	unfinite,
	values,
} from "./arbitraries";
import {
	aloneUnder,
	binsIn,
	binsSaid,
	colouring,
	finiteIn,
	holds,
	homes,
	namesUnder,
	offBins,
	repeats,
	saysRange,
	twoAlike,
	unkeyed,
	unwritten,
} from "./histogram-bins";
import { levelsOf, levelsOff } from "./histogram-levels";
import { noValueSaid, of, stopsOf } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";

/**
 * A histogram keeps every law of a chart for any values (none, one, all alike, huge, tiny,
 * missing, not finite), any references, any bins asked for, any highlighted range, any header
 * and any size; and its own: every finite value is counted in exactly one bin, each bar stands
 * on its bin (keyed by it, from edge to edge, as tall as its count on one scale from zero, the
 * one its count axis is numbered on), a bar is in colour exactly when its bin overlaps the
 * highlighted range, no two bins read alike in the measure's own words, and the edges under
 * the bars are named as an axis is: by two
 * numbers or more, or none (one value's one bin by its value alone). A law that reads the bins
 * back from the stops draws in a picture with room for a plot (`roomyEnvs`): a chart with no
 * room draws no bins and gives no stops, so the law would hold of it with nothing checked.
 */
const spread = fc.array(
	fc.oneof(
		{ weight: 6, arbitrary: values },
		{
			weight: 1,
			arbitrary: fc
				.tuple(fc.boolean(), fc.double({ min: 1e-6, max: 1e-3, noNaN: true }))
				.map(([below, size]) => (below ? -size : size)),
		},
	),
	{ maxLength: 400 },
);

/**
 * Values close together far from zero, as many as a long run gives: their names are wide and
 * their edges near, so even the names of the two ends may crowd under a narrow plot.
 */
const crowded = fc
	.record({
		steps: fc.array(fc.integer({ min: 0, max: 1000 }), { minLength: 1, maxLength: 300 }),
		base: fc.integer({ min: 0, max: 1_000_000 }),
		fine: fc.constantFrom(10, 1000, 100_000),
	})
	.map(({ steps, base, fine }) => steps.map((t) => base + t / fine));

const options: fc.Arbitrary<HistogramOptions> = fc
	.record({
		header: headers,
		measure: measures,
		references: fc.array(references, { maxLength: 4 }),
		bins: fc.option(fc.integer({ min: 1, max: 200 }), { nil: undefined }),
		highlight: fc.option(fc.tuple(numbers, numbers), { nil: undefined }),
		slot: fc.option(anySlots, { nil: undefined }),
	})
	.map(({ header, bins, highlight, slot, ...rest }) => ({
		...header,
		...rest,
		...(bins === undefined ? {} : { bins }),
		...(highlight === undefined ? {} : { highlight }),
		...(slot === undefined ? {} : { slot }),
	}));

/** An end of a highlighted range: mostly a number near the values, now and then one that is not finite. */
const ends = fc.oneof(
	{ weight: 8, arbitrary: fc.integer({ min: -100, max: 2100 }) },
	{ weight: 1, arbitrary: unfinite },
);

/** A measure that writes numbers as they are, so a bin's title reads back as its edges. */
const raw = { label: "Value", tick: String, text: String };

/** The raw measure, of whole things. */
const wholes = { ...raw, whole: true };

/** The raw measure, with the bins asked for when there are any. */
const binned = (bins: number | undefined): HistogramOptions => ({
	measure: raw,
	...(bins === undefined ? {} : { bins }),
});

describe("a histogram", () => {
	sceneLaws(
		fc.record({ given: spread, env: envs, options }).map(
			({ given, env, options: chosen }): Drawn => ({
				env,
				some: finiteIn(given).length > 0,
				// Not `valuesUnder`: a histogram of one value names its one bar by that value alone,
				// which its own law of edge names holds (below); the base law holds its count axis.
				draw: () => histogramChart(given, chosen, env),
				settled: () =>
					histogramChart(
						given.map((v: Value) => settled(v)),
						chosen,
						env,
					),
			}),
		),
	);

	it("counts every finite value in exactly one of its bins, each bin holds what it counts, and the summary counts the bins and the rest as having no value", () => {
		fc.assert(
			fc.property(spread, roomyEnvs, (given, env) => {
				const scene = histogramChart(given, { measure: raw }, env);
				const bins = binsIn(scene);
				const finite = finiteIn(given);
				expect(finite.filter((v) => homes(bins, v) !== 1)).toEqual([]);
				expect(
					bins.map((b, i) => finite.filter((v) => holds(b, v, i === bins.length - 1)).length),
				).toEqual(bins.map((b) => b.count));
				expect(noValueSaid(scene.summary, "value")).toBe(given.length - finite.length);
				expect(binsSaid(scene.summary)).toBe(bins.length);
			}),
		);
	});

	it("keeps in its slot's colour exactly the bars whose bins overlap the range, greys the rest, and says their share; a range with an end that is not finite is none", () => {
		fc.assert(
			fc.property(
				fc.array(fc.integer({ min: 0, max: 2000 }), { minLength: 1, maxLength: 300 }),
				fc.tuple(ends, ends),
				roomyEnvs,
				anySlots,
				(given, highlight, env, slot) => {
					const scene = histogramChart(given, { measure: raw, highlight, slot }, env);
					const { got, want, grey } = colouring(scene, highlight, slot);
					expect(got).toEqual(want);
					expect(grey).toBe(true);
					expect(saysRange(scene.summary, scene, highlight)).toBe(true);
				},
			),
		);
	});

	it("stands each bar on its bin: keyed by it, from edge to edge, as tall as its count on one scale from zero, the one its count axis is numbered on; and draws every level a host marks where its value stands on the bars' run, however far past the bars", () => {
		fc.assert(
			fc.property(
				spread,
				fc.option(fc.integer({ min: 1, max: 200 }), { nil: undefined }),
				fc.array(references, { maxLength: 3 }),
				roomyEnvs,
				(given, bins, marked, env) => {
					const scene = histogramChart(given, { ...binned(bins), references: marked }, env);
					const levels = levelsOf(marked);
					expect(offBins(scene, env, levels)).toEqual([]);
					expect(unkeyed(scene)).toEqual([]);
					expect(levelsOff(scene, levels)).toEqual([]);
				},
			),
		);
	});

	it("cuts whole things into bins on whole numbers: no bin of seats runs from 1 to 1.2", () => {
		fc.assert(
			fc.property(
				fc.array(fc.integer({ min: -50, max: 2000 }), { minLength: 1, maxLength: 200 }),
				fc.option(fc.integer({ min: 1, max: 200 }), { nil: undefined }),
				roomyEnvs,
				(given, bins, env) => {
					const scene = histogramChart(given, { ...binned(bins), measure: wholes }, env);
					const edges = binsIn(scene).flatMap((b) => [b.from, b.to]);
					expect(edges.filter((edge) => !Number.isInteger(edge))).toEqual([]);
				},
			),
		);
	});

	it("names no two bins alike in the measure's words, under the bars or in a pointer's title", () => {
		fc.assert(
			fc.property(crowded, measures, envs, (given, chosen, env) => {
				const scene = histogramChart(given, { measure: chosen }, env);
				const titles = stopsOf(scene).map((s) => s.title);
				expect(repeats(namesUnder(scene))).toEqual([]);
				expect(repeats(titles)).toEqual([]);
				expect(titles.filter((t) => twoAlike(t))).toEqual([]);
			}),
		);
	});

	it("names the edges under the bars by two numbers or more, or none: one alone only for a histogram of one value", () => {
		fc.assert(
			fc.property(fc.oneof(crowded, spread), measures, envs, (given, chosen, env) => {
				const scene = histogramChart(given, { measure: chosen }, env);
				expect(aloneUnder(scene)).toEqual([]);
			}),
		);
	});

	it("draws values all alike as one bar of all of them, naming no number but their own", () => {
		fc.assert(
			fc.property(
				numbers,
				fc.integer({ min: 1, max: 60 }),
				measures,
				roomyEnvs,
				(value, count, chosen, env) => {
					const given = Array.from({ length: count }, () => value);
					const scene = histogramChart(given, { measure: chosen }, env);
					expect(of(scene, "bar", "rect")).toHaveLength(1);
					expect(binsIn(scene).map((b) => b.count)).toEqual([count]);
					expect(unwritten(scene, [chosen.tick(value), chosen.text(value)])).toEqual([]);
				},
			),
		);
	});
});
