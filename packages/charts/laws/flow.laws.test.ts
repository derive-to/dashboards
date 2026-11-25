import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Env, type FlowData, flowChart, measure, type Value } from "../src/index";
import { sized } from "./every-kind-cases";
import {
	anyDrawn,
	envs,
	flowsGiven,
	looks,
	plainFlows,
	scriptFlows,
	settledFlow,
	spacious,
} from "./flow-cases";
import { unringed } from "./flow-ground";
import { crowded, offOneScale, owedOf, unaccounted, unstacked } from "./flow-links";
import {
	notAtLeast,
	openUnsaid,
	othersCut,
	outcomesUnsaid,
	overWhole,
	startsEntered,
	unisolated,
	unnamed,
	unnamedPaints,
} from "./flow-said";
import { sourcesDisagreeing, sourcesOverlapping } from "./flow-sources";
import { pastHeader, pastWords, stopsOf, texts } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { linesUnderCut, palette } from "./scene-reads";

/**
 * A flow keeps every law of a chart, for any flow: none, two stages or five, a few nodes a
 * stage or far more than fit, values missing, not finite, zero or below zero, two links for one
 * pair, any palette place, by branch or not. Its own laws: every ribbon is as thick as its value
 * and every bar as tall as its node's throughput, on one scale; at every node the ribbons of
 * each side stack inside its bar, none over another; the bars of a stage never overlap and lie
 * inside the plot; every link given is drawn, folded into Other, or named as not drawn, in the
 * reader's table with why; a node a link with no value enters or leaves, and a path with such a
 * link, is written as at least its value, with no share; no share is more than its whole; a
 * node's share of its sources is said only of sources none of which is upstream of another, and
 * a path's share of its source is of the node it leaves, as a node's is, so the two agree; a
 * label's numbers are set apart from its name, whatever script the name is in; every word over a
 * ribbon is set on a ring of the surface, in a paint that reads there, so it reads wherever
 * ribbons cross under it; every colour it draws but its own is named on some bar that wears it,
 * and a colour with no name gives way, so it draws wherever the same flow in its own colour
 * alone draws; a node that wears an outcome's colour says which outcome beside
 * its name; and the picture is the same whatever order the links are given in.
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
const scripts = fc.record({ flow: scriptFlows, env: spacious, look: looks });

/** A flow with its links in another order. */
const reordered = flows.chain((given) =>
	fc
		.shuffledSubarray([...given.flow.links], {
			minLength: given.flow.links.length,
			maxLength: given.flow.links.length,
		})
		.map((links) => ({ given, again: { ...given, flow: { ...given.flow, links } } })),
);

/** How the fixed cases look, unless they say otherwise: no header, the first place, not by branch. */
const LOOK = { header: {}, slot: 0, branches: false };

/** A flow by branch in a picture 160 by 100: its branches' nodes had no room for their names. */
const BRANCHED_SMALL: Given = {
	flow: {
		links: [
			{ from: "Start", to: "Starter", value: 50 },
			{ from: "Start", to: "Growth", value: 30 },
			{ from: "Start", to: "Scale", value: 20 },
			{ from: "Starter", to: "Monthly", value: 30 },
			{ from: "Starter", to: "Annual", value: 20 },
			{ from: "Growth", to: "Monthly", value: 10 },
			{ from: "Growth", to: "Annual", value: 20 },
			{ from: "Scale", to: "Annual", value: 20 },
		],
	},
	env: sized(160, 100),
	look: { ...LOOK, measure: measure("Accounts"), branches: true },
};

/**
 * A flow whose only way into a node is a link of zero: that node is no start, and the one start
 * is all of the first stage. It was made a start, and the true one written as 71% of all.
 */
const ENTERED_BY_ZERO: Given = {
	flow: {
		links: [
			{ from: "n0.0", to: "n1.0", value: 10 },
			{ from: "n0.0", to: "n1.1", value: 0 },
			{ from: "n1.1", to: "n2.0", value: 4 },
		],
	},
	env: sized(560, 240),
	look: { ...LOOK, measure: measure("Signups") },
};

/** A flow under a title in a picture 160 by 100, whose last stage folds two nodes into Other. */
const OTHER_SMALL: Given = {
	flow: {
		links: [
			{ from: "started", to: "kept", value: 1300 },
			{ from: "started", to: "left", value: 2700 },
			{ from: "kept", to: "discount", value: 700 },
			{ from: "kept", to: "paused", value: 400 },
			{ from: "kept", to: "plan", value: 200 },
		],
		nodes: [
			{ key: "started", label: "Started cancel" },
			{ key: "kept", label: "Kept", tone: "good" },
			{ key: "left", label: "Left", tone: "bad" },
			{ key: "discount", label: "Took a discount" },
			{ key: "paused", label: "Paused" },
			{ key: "plan", label: "Changed plan" },
		],
	},
	env: sized(160, 100),
	look: { ...LOOK, header: { title: "Cancel sessions" }, measure: measure("Sessions") },
};

/** A flow with a path of every kind it does not draw, and a node no path has: four reasons to name. */
const HOSTILE: Given = {
	flow: {
		links: [
			{ from: "started", to: "kept", value: 1300 },
			{ from: "started", to: "left", value: 2700 },
			{ from: "kept", to: "discount", value: null },
			{ from: "kept", to: "pause", value: 400 },
			{ from: "kept", to: "refund", value: -50 },
			{ from: "kept", to: "zero", value: 0 },
		],
		nodes: [
			{ key: "started", label: "Started cancel" },
			{ key: "kept", label: "Kept", tone: "good" },
			{ key: "left", label: "Left", tone: "bad" },
			{ key: "escalated", label: "Escalated" },
		],
	},
	env: sized(400, 240),
	look: { ...LOOK, measure: measure("Sessions") },
};

/**
 * One path between two nodes the host names with no words, in a picture 240 by 240, one ending
 * in a worse outcome: with no room for its share, its value alone fits, and the chart said it
 * was too small to draw, taking an empty name for one cut to nothing.
 */
const UNNAMED_OUTCOME: Given = {
	flow: {
		links: [{ from: "n0.0", to: "n1.0", value: 100 }],
		nodes: [
			{ key: "n0.0", label: "" },
			{ key: "n1.0", label: "", tone: "bad" },
		],
	},
	env: sized(240, 240),
	look: { ...LOOK, measure: measure("Value", { currency: "USD" }) },
};

/** The same with no outcome, by branch: its one branch wears a colour of its own. */
const UNNAMED_BRANCH: Given = {
	flow: {
		links: [{ from: "n0.0", to: "n1.0", value: 10 }],
		nodes: [
			{ key: "n0.0", label: "" },
			{ key: "n1.0", label: "" },
		],
	},
	env: sized(240, 240),
	look: { ...LOOK, measure: measure("Value", { currency: "USD" }), branches: true },
};

/**
 * Five stages in a picture 240 by 240, two worse outcomes ending in middle stages too narrow
 * for a name, and a better one at the end: the chart said it was too small to draw, for want
 * of a name for red.
 */
const CRAMPED_OUTCOME: Given = {
	flow: {
		links: [
			{ from: "visit", to: "trial", value: 1000 },
			{ from: "visit", to: "bounce", value: 3000 },
			{ from: "trial", to: "active", value: 600 },
			{ from: "trial", to: "idle", value: 400 },
			{ from: "active", to: "paid", value: 400 },
			{ from: "active", to: "churned", value: 200 },
			{ from: "paid", to: "renewed", value: 300 },
		],
		nodes: [
			{ key: "bounce", label: "Bounced", tone: "bad" },
			{ key: "churned", label: "Churned", tone: "bad" },
			{ key: "renewed", label: "Renewed", tone: "good" },
		],
	},
	env: sized(240, 240),
	look: { ...LOOK, measure: measure("Accounts", { whole: true }) },
};

/** The same flow with no node's outcome. */
const toneless = (flow: FlowData<Value>): FlowData<Value> => ({
	links: flow.links,
	nodes: (flow.nodes ?? []).map(({ tone: _tone, ...node }) => node),
});

/** A flow as the laws of every chart read it. */
const drawnOf = (given: Given): Drawn => ({
	env: given.env,
	some: anyDrawn(given.flow),
	draw: () => chart(given),
	settled: () => chart({ ...given, flow: settledFlow(given.flow) }),
});

describe("a flow", () => {
	sceneLaws(
		flows.map((given) => drawnOf(given)),
		[UNNAMED_OUTCOME, UNNAMED_BRANCH, CRAMPED_OUTCOME].map((given) => drawnOf(given)),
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

	it("draws every link given, folds it into Other, or names it as not drawn, by why", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				const scene = chart(given);
				expect(unaccounted(scene, owedOf(settledFlow(given.flow)))).toEqual([]);
				expect(unnamed(scene, given.flow)).toEqual([]);
			}),
		);
	});

	it("writes a node or path a link with no value enters or leaves as at least its value, with no share", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				expect(notAtLeast(chart(given), given.flow)).toEqual([]);
			}),
		);
	});

	it("names every node known only in part in the summary, as at least its value", () => {
		// The middle node of a cancel flow, whose link to Paused has no value.
		const kept: Given["flow"] = {
			links: [
				{ from: "n0.0", to: "n1.0", value: 4000 },
				{ from: "n1.0", to: "n2.0", value: 1300 },
				{ from: "n1.0", to: "n2.1", value: null },
				{ from: "n0.0", to: "n2.2", value: 2700 },
			],
		};
		fc.assert(
			fc.property(roomy, (given) => {
				const links = { links: given.flow.links };
				const scene = chart({ ...given, flow: links });
				expect(openUnsaid(scene.summary, links.links)).toEqual([]);
			}),
			{
				examples: [
					[
						{
							flow: kept,
							env: sized(900, 400),
							look: { ...LOOK, measure: measure("Accounts", { whole: true }) },
						},
					],
					// A path so small its size is nothing beside the largest: its node is no end.
					[
						{
							flow: {
								links: [
									{ from: "n0.1", to: "n1.0", value: Number.NaN },
									{ from: "n0.0", to: "n1.0", value: 2 },
									{ from: "n0.1", to: "n1.1", value: 5e-324 },
								],
							},
							env: sized(720, 480),
							look: { ...LOOK, measure: measure("Value", { currency: "USD" }) },
						},
					],
				],
			},
		);
	});

	it("writes a node's share only when it is at most its whole", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				expect(overWhole(chart(given))).toEqual([]);
			}),
		);
	});

	it("sets every word over a ribbon on a ring of the surface, in a paint that reads there", () => {
		fc.assert(
			fc.property(flows, (given) => {
				expect(unringed(chart(given), given.env.measure)).toEqual([]);
			}),
		);
	});

	it("sets a label's numbers apart from its name, one run, whatever script the name is in", () => {
		fc.assert(
			fc.property(scripts, (given) => {
				expect(unisolated(chart(given))).toEqual([]);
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

	it("tells a path the same share of its source as the node it enters, when that node has one source", () => {
		// A middle stage that keeps some of what enters it: the path from it, and the node it enters,
		// are the same 900 of the same 1,200.
		const kept: Given = {
			flow: {
				links: [
					{ from: "trial", to: "paid", value: 1200 },
					{ from: "trial", to: "lapsed", value: 3800 },
					{ from: "paid", to: "renewed", value: 900 },
				],
			},
			env: sized(900, 400),
			look: { ...LOOK, measure: measure("Accounts", { whole: true }) },
		};
		fc.assert(
			fc.property(roomy, (given) => {
				expect(sourcesDisagreeing(chart(given))).toEqual([]);
			}),
			{ examples: [[kept]] },
		);
	});

	it("draws no path and writes no share of a measure that does not add up, and says why on screen", () => {
		fc.assert(
			fc.property(
				roomy.filter((given) => given.flow.links.length > 0),
				(given) => {
					const rate = measure("Churn", { percent: true });
					const scene = chart({ ...given, look: { ...given.look, measure: rate } });
					expect(pastHeader(scene)).toEqual(["more"]);
					expect(texts(scene, "more")).toEqual(["These values do not add up to a whole"]);
					expect(stopsOf(scene)).toEqual([]);
					expect(scene.summary).toMatch(
						/Its values do not add up to a whole, so no path is drawn\.$/u,
					);
				},
			),
		);
	});

	it("names every colour it draws but its own on some bar that wears it", () => {
		fc.assert(
			fc.property(flows, (given) => {
				expect(unnamedPaints(chart(given), palette(given.look.slot))).toEqual([]);
			}),
			{ examples: [[BRANCHED_SMALL]] },
		);
	});

	it("draws wherever the same flow in its own colour alone draws: a colour with no name gives way, never the picture", () => {
		fc.assert(
			fc.property(flows, (given) => {
				const oneColour = chart({
					...given,
					flow: toneless(given.flow),
					look: { ...given.look, branches: false },
				});
				expect(pastWords(chart(given)).length > 0).toBe(pastWords(oneColour).length > 0);
			}),
			{ examples: [[BRANCHED_SMALL], [UNNAMED_OUTCOME], [UNNAMED_BRANCH], [CRAMPED_OUTCOME]] },
		);
	});

	it("says beside every node that wears an outcome's colour which outcome, so its colour is not the only cue", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				expect(outcomesUnsaid(chart(given))).toEqual([]);
			}),
		);
	});

	it("writes the line naming what it does not draw whole, a count of the rest only after a name", () => {
		fc.assert(
			fc.property(flows, (given) => {
				expect(linesUnderCut(chart(given))).toEqual([]);
			}),
			{
				examples: [[HOSTILE], [{ ...HOSTILE, env: sized(375, 300) }]],
			},
		);
	});

	it("never makes a start of a node a link given enters, though that link is not drawn", () => {
		fc.assert(
			fc.property(flows, (given) => {
				const links = { links: given.flow.links };
				expect(startsEntered(links, chart({ ...given, flow: links }))).toEqual([]);
			}),
			{ examples: [[ENTERED_BY_ZERO]] },
		);
	});

	it("writes an Other's name, which says how many it holds, whole or not at all: never cut", () => {
		fc.assert(
			fc.property(flows, (given) => {
				expect(othersCut(chart(given))).toEqual([]);
			}),
			{ examples: [[OTHER_SMALL], [{ ...OTHER_SMALL, env: sized(170, 100) }]] },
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
