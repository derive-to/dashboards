import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Env, type FlowData, flowChart, type Value } from "../src/index";
import { anyDrawn, envs, flowsGiven, looks, plainFlows, settledFlow, spacious } from "./flow-cases";
import { crowded, offOneScale, owedOf, unaccounted, unstacked } from "./flow-links";
import { sourcesOverlapping } from "./flow-sources";
import { type Drawn, sceneLaws } from "./scene-laws";

/**
 * A flow keeps every law of a chart, for any flow: none, two stages or five, a few nodes a
 * stage or far more than fit, values missing, not finite, zero or below zero, two links for one
 * pair, any palette place, by branch or not. Its own laws: every ribbon is as thick as its value
 * and every bar as tall as its node's throughput, on one scale; at every node the ribbons of
 * each side stack inside its bar, none over another; the bars of a stage never overlap and lie
 * inside the plot; every link given is drawn, folded into Other, or counted as not drawn;
 * a node's share of its sources is said only of sources none of which is upstream of another;
 * and the picture is the same whatever order the links are given in.
 */
type Given = {
	flow: FlowData<Value>;
	env: Env;
	look: typeof looks extends fc.Arbitrary<infer T> ? T : never;
};

const chart = ({ flow, env, look }: Given) =>
	flowChart(
		flow,
		{ ...look.header, measure: look.measure, slot: look.slot, branches: look.branches },
		env,
	);

const flows = fc.record({ flow: flowsGiven, env: envs, look: looks });
const roomy = fc.record({ flow: flowsGiven, env: spacious, look: looks });
const plain = fc.record({ flow: plainFlows, env: spacious, look: looks });

/** A flow with its links in another order. */
const reordered = flows.chain((given) =>
	fc
		.shuffledSubarray([...given.flow.links], {
			minLength: given.flow.links.length,
			maxLength: given.flow.links.length,
		})
		.map((links) => ({ given, again: { ...given, flow: { ...given.flow, links } } })),
);

describe("a flow", () => {
	sceneLaws(
		flows.map(
			(given): Drawn => ({
				env: given.env,
				some: anyDrawn(given.flow),
				draw: () => chart(given),
				settled: () => chart({ ...given, flow: settledFlow(given.flow) }),
			}),
		),
	);

	it("draws every ribbon as thick as its value, and every node as tall as its throughput, on one scale", () => {
		fc.assert(
			fc.property(plain, (given) => {
				expect(offOneScale(chart(given), owedOf(given.flow))).toEqual([]);
			}),
		);
	});

	it("stacks the ribbons on each side of a node inside its bar, none over another", () => {
		fc.assert(
			fc.property(flows, (given) => {
				expect(unstacked(chart(given))).toEqual([]);
			}),
		);
	});

	it("keeps the nodes of a stage apart, inside the plot", () => {
		fc.assert(
			fc.property(flows, (given) => {
				expect(crowded(chart(given))).toEqual([]);
			}),
		);
	});

	it("draws every link given, folds it into Other, or counts it as not drawn", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				expect(unaccounted(chart(given), owedOf(settledFlow(given.flow)))).toEqual([]);
			}),
		);
	});

	it("tells a node's share of its sources only when none of them is upstream of another", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				expect(sourcesOverlapping(chart(given))).toEqual([]);
			}),
		);
	});

	it("draws the same picture whatever order the links come in", () => {
		fc.assert(
			fc.property(reordered, ({ given, again }) => {
				expect(JSON.stringify(chart(again))).toBe(JSON.stringify(chart(given)));
			}),
		);
	});
});
