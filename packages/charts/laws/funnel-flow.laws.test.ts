import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { percentText } from "../src/data/format";
import type { FunnelStep, Measure, Value } from "../src/index";
import { cleaned, flowOf } from "../src/kinds/funnel-data";
import { measures } from "./arbitraries";
import { stepLists } from "./funnel-cases";
import { acrossGaps, chained, lowestDrop, negatives, unknown, untied } from "./funnel-flow";

/**
 * The flow a funnel works out from its steps, before any of it is drawn, is tied to the data:
 * each rate and share gives its step's value back, nothing is below zero, no rate is worked out
 * across a gap and none is left out where both steps have a count, and the step marked is the
 * drop, as its numbers read, that kept the least.
 */
describe("the flow through a funnel", () => {
	const lists = stepLists;

	/** The flow the chart works out from some steps, as it is given them, read by a measure. */
	const flowFrom = (list: readonly FunnelStep<Value>[], reads: Measure) =>
		flowOf(
			cleaned(list, reads).map((s) => s.value),
			{ measure: reads, percent: percentText("en-US") },
		);

	it("gives each step's value back from its rate and the step before, and its share and the first", () => {
		fc.assert(
			fc.property(lists, measures, (list, reads) => {
				expect(untied(list, flowFrom(list, reads))).toEqual([]);
			}),
		);
	});

	it("makes each step's share of the first the product of the rates up to it", () => {
		fc.assert(
			fc.property(lists, measures, (list, reads) => {
				expect(chained(list, flowFrom(list, reads)).filter((ok) => !ok)).toEqual([]);
			}),
		);
	});

	it("knows a rate and a share whenever both values are above zero", () => {
		fc.assert(
			fc.property(lists, measures, (list, reads) => {
				expect(unknown(list, flowFrom(list, reads))).toEqual([]);
			}),
		);
	});

	it("has no rate or share below zero", () => {
		fc.assert(
			fc.property(lists, measures, (list, reads) => {
				expect(negatives(flowFrom(list, reads))).toEqual([]);
			}),
		);
	});

	it("works out no rate or share at or across a step with no value", () => {
		fc.assert(
			fc.property(lists, measures, (list, reads) => {
				expect(acrossGaps(list, flowFrom(list, reads)).filter((r) => r !== null)).toEqual([]);
			}),
		);
	});

	it("marks the drop with the lowest rate, and none when no step dropped as its numbers read, a rate is not known or the lowest two read alike", () => {
		fc.assert(
			fc.property(lists, measures, (list, reads) => {
				expect(flowFrom(list, reads).leak).toBe(lowestDrop(list, reads.text));
			}),
		);
	});
});
