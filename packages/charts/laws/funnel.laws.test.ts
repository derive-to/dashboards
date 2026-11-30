import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { funnelChart, keyOf, measure as measureOf, type Scene, tableMeasure } from "../src/index";
import {
	anySlots,
	envs,
	headers,
	keyed,
	measures,
	names,
	numbers,
	roomyEnvs,
	settled,
} from "./arbitraries";
import { stepLists } from "./funnel-cases";
import { countOf, dropMisnamed, dropWorthOff, lowestDrop } from "./funnel-flow";
import {
	barsMispainted,
	markedDrops,
	ratesMissing,
	ratesMiswritten,
	restCounted,
	stepsAstray,
	stepsOffData,
} from "./funnel-rows";
import { numbersUneven } from "./row-bars";
import { noValueSaid, stopsOf } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";

/**
 * A funnel keeps every law of a chart, for any steps: none, one, more than fit, values missing,
 * not finite, zero or below zero, two with one label, any palette place. Its own laws: its bars
 * all start at one edge with lengths in proportion to their steps; the steps drawn are the
 * first, the rest counted under them, and every one when a few have the room; the summary
 * counts every step with no value; the share written between two rows is the share of the
 * two values on either side, its arrow the way its number reads; the step marked in the picture
 * and named in the summary is the one the law finds lost the most; and the flow through it is
 * tied to the data: each rate and share gives its step's value back, nothing is below zero, no
 * rate is worked out across a gap and none is left out where both steps have a count, and the
 * step marked is the drop, as its numbers read, that kept the least.
 */
const funnels = fc.record({
	steps: stepLists,
	env: envs,
	header: headers,
	measure: measures,
	slot: anySlots,
});

type Given = typeof funnels extends fc.Arbitrary<infer T> ? T : never;

const chart = ({ steps: given, env, header, measure, slot }: Given) =>
	funnelChart(given, { ...header, measure, slot }, env);

/** A few steps, each with a count, in a chart with room for them all. */
const roomy = fc.record({
	steps: keyed(
		fc.array(fc.record({ label: names, value: numbers.map((n) => Math.abs(n)) }), {
			minLength: 1,
			maxLength: 5,
		}),
	),
	env: roomyEnvs,
	header: headers,
	measure: measures,
	slot: anySlots,
});

/**
 * A few steps named shortly, each with a count of people (up to a million), in a wide, tall
 * picture with no header: room for every word a funnel writes.
 */
const spacious = fc.record({
	steps: fc
		.array(fc.integer({ min: 0, max: 1_000_000 }), { minLength: 1, maxLength: 4 })
		.map((counts) => counts.map((value, i) => ({ label: `S${String(i)}`, value }))),
	env: roomyEnvs.map((env) => ({ ...env, width: env.width + 480, height: env.height + 240 })),
	header: fc.constant({}),
	measure: measures,
	slot: anySlots,
});

/** The keys of the steps a pointer finds, top to bottom. */
const stopKeys = (scene: Scene) => stopsOf(scene).map((stop) => stop.key);

describe("a funnel", () => {
	sceneLaws(
		funnels.map(
			(given): Drawn => ({
				env: given.env,
				// A count below zero is no count: a funnel has nothing to draw for it.
				some: given.steps.some((s) => countOf(s) !== null),
				draw: () => chart(given),
				settled: () =>
					chart({
						...given,
						steps: given.steps.map((s) => ({ ...s, value: settled(s.value) })),
					}),
			}),
		),
	);

	it("draws each bar on its step's row under its step's key, and the pale bar on the next step's", () => {
		fc.assert(
			fc.property(funnels, (given) => {
				expect(stepsAstray(chart(given), given.steps)).toEqual([]);
			}),
		);
	});

	it("starts every bar at the zero line, its length its step's value on one scale with every other bar", () => {
		fc.assert(
			fc.property(funnels, (given) => {
				expect(stepsOffData(chart(given), given.steps, given.measure)).toEqual([]);
			}),
		);
	});

	it("draws every bar, and the pale bar under it, in the chart's own colour at its slot", () => {
		fc.assert(
			fc.property(funnels, (given) => {
				expect(barsMispainted(chart(given), given.steps, given.slot)).toEqual([]);
			}),
		);
	});

	it("draws the first steps that fit and counts the rest in one line under them", () => {
		fc.assert(
			fc.property(funnels, (given) => {
				const scene = chart(given);
				expect(restCounted(scene, given.steps)).toBe(true);
				expect(stepsAstray(scene, given.steps)).toEqual([]);
			}),
		);
	});

	it("draws every step when a few, each with a count, have the room", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				expect(stopKeys(chart(given))).toEqual(given.steps.map((s) => keyOf(s)));
			}),
		);
	});

	it("counts in its summary every step given that has no value, a count below zero among them", () => {
		fc.assert(
			fc.property(funnels, (given) => {
				const none = given.steps.filter((s) => countOf(s) === null).length;
				expect(noValueSaid(chart(given).summary, "step")).toBe(none);
			}),
		);
	});

	it("writes between two rows the share of the two values on either side, arrowed the way it reads", () => {
		fc.assert(
			fc.property(funnels, (given) => {
				expect(ratesMiswritten(chart(given), given.steps)).toEqual([]);
			}),
		);
	});

	it.each([
		{ counts: [2, Number.MIN_VALUE, 0], largest: [2] },
		// Both first transitions retain exactly 62.5% of the decimal counts.
		{ counts: [6.4e-323, 4e-323, 2.5e-323, 2e-323], largest: [] },
		{ counts: [6.4e-323, 4e-323, 2e-323, 2e-323], largest: [2] },
		// Two rates above nothing, each under a hundredth of a percent, both read "<0.01%": a
		// reader cannot tell which lost more, so neither is the largest drop.
		{ counts: [1e10, 1e-318, Number.MIN_VALUE], largest: [] },
	])("marks only a uniquely largest displayed drop for $counts", ({ counts, largest }) => {
		const steps = counts.map((value, i) => ({ label: `Step ${String(i)}`, value }));
		const reads = measureOf("Value", { locale: "en-US" });
		const env = { width: 640, height: 320, measure: tableMeasure, locale: "en-US" };
		const scene = funnelChart(steps, { measure: reads }, env);
		expect(ratesMissing(scene, steps, true)).toEqual([]);
		expect(ratesMiswritten(scene, steps)).toEqual([]);
		expect(lowestDrop(steps, reads.text)).toBe(largest[0] ?? null);
		expect(markedDrops(scene)).toEqual(largest);
	});

	it("says in its summary that a share below float range continues, not none: <0.01%", () => {
		const steps = [1e308, Number.MIN_VALUE].map((value, i) => ({
			label: `Step ${String(i)}`,
			value,
		}));
		const reads = measureOf("Value", { locale: "en-US" });
		const env = { width: 640, height: 320, measure: tableMeasure, locale: "en-US" };
		expect(funnelChart(steps, { measure: reads }, env).summary).toContain("<0.01% continue");
	});

	it("writes a number beside every bar or beside none, and a rate between every two steps that have one or between none", () => {
		fc.assert(
			fc.property(funnels, (given) => {
				const scene = chart(given);
				expect(numbersUneven(scene)).toBe(false);
				expect(ratesMissing(scene, given.steps)).toEqual([]);
			}),
		);
	});

	it("with room to spare, writes every rate and marks the largest drop in words", () => {
		fc.assert(
			fc.property(spacious, (given) => {
				const scene = chart(given);
				const owed = lowestDrop(given.steps, given.measure.text);
				expect(ratesMissing(scene, given.steps, true)).toEqual([]);
				expect(markedDrops(scene)).toEqual([owed].filter((at) => at !== null));
			}),
		);
	});

	it("marks as the largest drop only the step the law finds, and names it in its summary", () => {
		fc.assert(
			fc.property(funnels, (given) => {
				const scene = chart(given);
				const owed = lowestDrop(given.steps, given.measure.text);
				expect(markedDrops(scene).filter((at) => at !== owed)).toEqual([]);
				expect(markedDrops(scene).length).toBeLessThan(2);
				expect(dropMisnamed(scene.summary, given.steps, owed)).toEqual([]);
			}),
		);
	});

	it("says its largest drop is worse where more is better and better where fewer is, as its colour does", () => {
		fc.assert(
			fc.property(funnels, (given) => {
				const owed = lowestDrop(given.steps, given.measure.text);
				expect(dropWorthOff(chart(given).summary, owed, given.measure.better)).toEqual([]);
			}),
		);
	});
});
