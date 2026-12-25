import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { percentText } from "../src/data/format";
import { type FunnelStep, type Measure, measure, type Value } from "../src/index";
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
/** A step of no name. */
const step = (value: Value): FunnelStep<Value> => ({ label: "", value });

const USD = measure("Value", { currency: "USD" });

describe("the flow through a funnel", () => {
	const lists = stepLists;

	/** The flow the chart works out from some steps, as it is given them, read by a measure. */
	const flowFrom = (list: readonly FunnelStep<Value>[], reads: Measure) =>
		flowOf(cleaned(list, reads), { measure: reads, percent: percentText({ locale: "en-US" }) });

	it("gives each step's value back from its rate and the step before, and its share and the first", () => {
		fc.assert(
			fc.property(lists, measures, (list, reads) => {
				expect(untied(list, flowFrom(list, reads))).toEqual([]);
			}),
			{
				examples: [
					// Read by their digits, as a reader reads them, 2.1e-322 is 42 of 5e-324; as floats, 43.
					[[step(5e-324), step(0), step(2.1e-322)], USD],
				],
			},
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
			{
				// A rate past 2^1000, worked out exactly from the digits, is still a number.
				examples: [[[step(1.0267047051616856e-304), step(1)], USD]],
			},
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
