import * as fc from "fast-check";
import type { Env, FlowData, FlowNode, Value } from "../src/index";
import {
	envs,
	headers,
	measures,
	names,
	placeSlots,
	roomyEnvs,
	settled,
	values,
} from "./arbitraries";

// The flows every law of a flow is drawn from: two to five layers of nodes, a few in each and
// now and then far more than a stage has room for, joined by links that only run to a later
// layer (so no loop is ever made), one link a pair of nodes (a second is refused), and values
// as a host might send them: missing, not finite, zero, below zero, huge and tiny. Sometimes the
// host lists its nodes, with names and outcomes; sometimes a node is named by its key alone.

/** A node's key: its layer and its place in it. */
const keyAt = (layer: number, place: number) => `n${String(layer)}.${String(place)}`;

/** A layer's size: a few nodes, now and then more than a stage has room for. */
const layerSize = fc.oneof(
	{ weight: 6, arbitrary: fc.integer({ min: 1, max: 5 }) },
	{ weight: 1, arbitrary: fc.integer({ min: 10, max: 24 }) },
);

/** A link as four numbers that pick its two ends among the layers, and its value. */
const linkPick = (value: fc.Arbitrary<number | null>) =>
	fc.record({ a: fc.nat(), b: fc.nat(), c: fc.nat(), d: fc.nat(), value });

type Pick = { a: number; b: number; c: number; d: number; value: number | null };

/** A link from its picks: from a layer to a later one, so the flow runs one way. */
function linkOf(pick: Pick, sizes: readonly number[]) {
	const layers = sizes.length;
	const from = pick.a % (layers - 1);
	const to = from + 1 + (pick.b % (layers - 1 - from));
	return {
		from: keyAt(from, pick.c % (sizes[from] ?? 1)),
		to: keyAt(to, pick.d % (sizes[to] ?? 1)),
		value: pick.value,
	};
}

/**
 * The host's list of nodes, when it gives one: a name for each node a link names, now and then
 * an outcome, and now and then a node no link names, as a fixed list a period has no rows for.
 */
function nodesOf(
	links: readonly { from: string; to: string }[],
	given: {
		labels: readonly string[];
		tones: readonly (FlowNode["tone"] | undefined)[];
		spare: number;
	},
): FlowNode[] {
	const spare = Array.from({ length: given.spare }, (_v, i) => `spare.${String(i)}`);
	const keys = [...new Set(links.flatMap((link) => [link.from, link.to])), ...spare];
	return keys.map((key, i) => {
		const tone = given.tones[i % given.tones.length];
		return {
			key,
			label: given.labels[i % given.labels.length] ?? key,
			...(tone === undefined ? {} : { tone }),
		};
	});
}

/** The layers' sizes, picks of links among them, and the host's own names, when it gives them. */
const shapes = (value: fc.Arbitrary<number | null>, sizes: fc.Arbitrary<number>) =>
	fc.record({
		sizes: fc.array(sizes, { minLength: 2, maxLength: 5 }),
		picks: fc.array(linkPick(value), { maxLength: 40 }),
		listed: fc.boolean(),
		spare: fc.nat({ max: 2 }),
		labels: fc.array(names, { minLength: 1, maxLength: 8 }),
		tones: fc.array(
			fc.constantFrom(undefined, "good" as const, "bad" as const, "neutral" as const),
			{
				minLength: 1,
				maxLength: 4,
			},
		),
	});

/** The links with the first of each pair of nodes kept: a flow takes one link a pair. */
const onceEach = <T extends { from: string; to: string }>(links: readonly T[]): T[] =>
	[
		...new Map(links.toReversed().map((link) => [`${link.from}\u0000${link.to}`, link])).values(),
	].toReversed();

/** A flow made from its shape. */
function flowOf(shape: {
	sizes: readonly number[];
	picks: readonly Pick[];
	listed: boolean;
	spare: number;
	labels: readonly string[];
	tones: readonly (FlowNode["tone"] | undefined)[];
}): FlowData<Value> {
	const links = onceEach(shape.picks.map((pick) => linkOf(pick, shape.sizes)));
	return shape.listed ? { links, nodes: nodesOf(links, shape) } : { links };
}

/** Any flow, with values as a host might send them. */
export const flowsGiven = shapes(values, layerSize).map((shape) => flowOf(shape));

/** A flow of a few nodes a stage, each link with a count above zero: no stage folds, every link is drawn. */
export const plainFlows = shapes(
	fc.integer({ min: 1, max: 100_000 }),
	fc.integer({ min: 1, max: 5 }),
).map((shape) => flowOf(shape));

/**
 * A name in any script: letters read left to right and right to left, digits, spaces, and the
 * marks that set which way a text reads, open and close isolates among them.
 */
const scriptNames = fc.string({
	unit: fc.constantFrom(
		"a",
		"Z",
		"7",
		" ",
		"\u0628",
		"\u0633",
		"\u05E2",
		"\u05E9",
		"\u200E",
		"\u200F",
		"\u202B",
		"\u202E",
		"\u2066",
		"\u2067",
		"\u2068",
		"\u2069",
	),
	minLength: 1,
	maxLength: 12,
});

/** A plain flow whose every node is named by the host, in any script. */
export const scriptFlows = fc
	.record({ flow: plainFlows, labels: fc.array(scriptNames, { minLength: 1, maxLength: 8 }) })
	.map(({ flow, labels }) => {
		const keys = [...new Set(flow.links.flatMap((link) => [link.from, link.to]))];
		return {
			links: flow.links,
			nodes: keys.map((key, i) => ({ key, label: labels[i % labels.length] ?? key })),
		};
	});

/** The flow with every value that is not finite taken as missing. */
export const settledFlow = (flow: FlowData<Value>): FlowData<Value> => ({
	...flow,
	links: flow.links.map((link) => ({ ...link, value: settled(link.value) })),
});

/** Whether a flow has anything to draw: a link with a finite value above zero. */
export const anyDrawn = (flow: FlowData<Value>) =>
	flow.links.some((link) => {
		const value = settled(link.value);
		return value !== null && value > 0;
	});

/** The options a flow may be drawn in: of a measure that adds up, which alone has paths to draw. */
export const looks = fc.record({
	header: headers,
	measure: measures.filter((measure) => measure.additive !== false),
	slot: placeSlots,
	branches: fc.boolean(),
});

/** A wide, tall picture with no header: room for every stage a flow here has. */
export const spacious: fc.Arbitrary<Env> = roomyEnvs.map((env) => ({
	...env,
	width: env.width + 480,
	height: env.height + 240,
}));

export { envs };
