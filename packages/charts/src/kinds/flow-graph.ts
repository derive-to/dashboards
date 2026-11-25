import { type Reading, readingOf, readOrder } from "../data/digits";
import { most } from "../data/range";
import { textOrder } from "../data/rows";
import { type Share, shareOf } from "../data/shares";
import { addUp } from "../data/sum";
import type { Cleaned, FlowNode, FlowTone, Path, Unseen } from "./flow-data";

// A flow as a graph of stages: each node's stage is its longest path from a node nothing flows
// into, by every link given, drawn or not, so every path runs left to right and a node a link
// not drawn enters is no start; each node's throughput is the larger of what flows in and what
// flows out. Worked out once, before any room is known, so the summary and the picture read the
// same numbers. Sizes are values over the largest path's, so a flow of tiny numbers lays out as
// well as one of huge ones; a share is of the values, as a reader works it out from the digits
// they read (`shareOf`). A node a link with no value enters or leaves is `open`: at least its
// throughput, so no share is said of it, nor of a whole it is part of; nor of a node something
// flows into with more out than in, which holds more than came to it.

/** A path with its size: its value over the largest path's. */
export type SizedPath = Path & { size: number };

/**
 * A node of the graph, as it is laid out and said. Its throughput, the larger of what flows in
 * and what flows out, is read as a reader reads it (`Reading`): with its digits, added exactly,
 * when every path of that side has them, and the digits each path is read by, added exactly.
 */
export type GraphNode = Reading & {
	key: string;
	label: string;
	tone?: FlowTone | undefined;
	/** Its throughput as a size. */
	size: number;
	/** What flows in and out, as sizes, and as values. */
	into: number;
	out: number;
	flowed: { into: number; out: number };
	stage: number;
	/**
	 * Whether more flows out of it than into it, as a reader adds them up, for a node a link
	 * enters: it holds more than came to it, so it has no share of a whole.
	 */
	more: boolean;
	/** Its place in the host's list of nodes, for a tie; after every listed node when it is not listed. */
	listed: number;
	/** For the node that holds the smallest of a stage: how many it holds. */
	holds?: number;
	/** Whether a link with no value enters or leaves it: then it is at least its throughput. */
	open: boolean;
};

/**
 * The graph: its nodes, its paths, how many stages, and the whole of the first stage, which every
 * share is of; the links with nothing to draw, the nodes the host names that no link has, and
 * each node's name by its key, a node no path drawn reaches too.
 */
export type Graph = {
	nodes: GraphNode[];
	paths: SizedPath[];
	stages: number;
	whole: Amount;
	unseen: readonly Unseen[];
	/** The nodes the host lists that no link has, each with its name: the host's, else its key. */
	unlinked: readonly (FlowNode & { label: string })[];
	nameOf: (key: string) => string;
};

/**
 * A whole as a value and as a size, and a part's share of it: worked out from the values it adds
 * up, as a reader works it out, so values whose sum is past what a number holds still share it
 * truly. It is `open` when a value of it is only known to be at least what it is.
 */
export type Amount = { value: number; size: number; share: Share; open: boolean };

/** What a whole is made of: values, their sizes, and whether each is known only to be at least it. */
type Made = Reading & { size: number; open?: boolean };

/** A whole of some values, and their sizes: what a share of it is worked out by. */
export const amountOf = (of: readonly Made[]): Amount => ({
	value: addUp(of, (one) => one.value),
	size: addUp(of, (one) => one.size),
	share: shareOf(of),
	open: of.some((one) => one.open === true),
});

/**
 * A part's share of a whole, as a flow says it: none when either is known only to be at least
 * its value (a missing value is not zero), when there is no whole, or when the part is more than
 * it, or holds more than came to it (a node with more out than in), which no share of a whole
 * can be.
 */
export function shareIn(
	part: Reading & { open?: boolean; more?: boolean },
	whole: Amount,
): number | undefined {
	if (part.open === true || part.more === true || whole.open) return undefined;
	const share = whole.share(part);
	return share === null || share > 1 ? undefined : share;
}

/** Whether more flows out of a node than into it, as a reader adds up each side. */
export const moreOut = (into: readonly Reading[], out: readonly Reading[]) =>
	readOrder(readingOf(out), readingOf(into)) > 0;

/** Each node's stage: its longest path from a node nothing flows into, by the links given. */
function stagesOf(
	keys: readonly string[],
	paths: readonly { from: string; to: string }[],
): Map<string, number> {
	const waiting = new Map(keys.map((key) => [key, 0]));
	for (const { to } of paths) waiting.set(to, (waiting.get(to) ?? 0) + 1);
	const next = Map.groupBy(paths, (path) => path.from);
	const stage = new Map(keys.map((key) => [key, 0]));
	const ready = keys.filter((key) => waiting.get(key) === 0);
	// A node all of whose sources are staged joins the end of the list as it is walked: taking
	// each from the front instead would move the whole list once a node.
	for (const key of ready) {
		const at = stage.get(key) ?? 0;
		for (const { to } of next.get(key) ?? []) {
			stage.set(to, Math.max(stage.get(to) ?? 0, at + 1));
			const left = (waiting.get(to) ?? 0) - 1;
			waiting.set(to, left);
			if (left === 0) ready.push(to);
		}
	}
	return stage;
}

/** The paths into and out of each node. */
function flowsOf(paths: readonly SizedPath[]) {
	return {
		into: Map.groupBy(paths, (path) => path.to),
		out: Map.groupBy(paths, (path) => path.from),
	};
}

/**
 * What passes through a node: its throughput in value and in size, read as a reader reads it
 * (the paths of its larger side added up), and what flows in and out.
 */
function throughOf(key: string, flows: ReturnType<typeof flowsOf>) {
	const intoPaths = flows.into.get(key) ?? [];
	const outPaths = flows.out.get(key) ?? [];
	const into = addUp(intoPaths, (path) => path.size);
	const out = addUp(outPaths, (path) => path.size);
	const inward = addUp(intoPaths, (path) => path.value);
	const outward = addUp(outPaths, (path) => path.value);
	const { digits, seen } = readingOf(inward >= outward ? intoPaths : outPaths);
	return {
		value: Math.max(inward, outward),
		digits,
		seen,
		size: Math.max(into, out),
		into,
		out,
		flowed: { into: inward, out: outward },
	};
}

/** The flow as a graph, its nodes named by the host's list, in code-unit order of their keys. */
export function graphOf(data: Cleaned, named: readonly FlowNode[] = []): Graph {
	const largest = most(
		data.paths.map((path) => path.value),
		0,
	);
	const paths = data.paths.map((path) => ({ ...path, size: path.value / largest }));
	const keys = [...new Set(paths.flatMap((path) => [path.from, path.to]))].toSorted(textOrder);
	// A link not drawn still places its nodes: a node only it enters is no start.
	const links = [...data.paths, ...data.unseen];
	const every = [...new Set(links.flatMap((link) => [link.from, link.to]))].toSorted(textOrder);
	const stage = stagesOf(every, links);
	const flows = flowsOf(paths);
	const listed = new Map(named.map((node, i) => [node.key, { node, i }]));
	const nodes = keys.map((key): GraphNode => {
		const given = listed.get(key);
		const at = stage.get(key) ?? 0;
		return {
			key,
			label: given?.node.label ?? key,
			tone: given?.node.tone,
			...throughOf(key, flows),
			stage: at,
			more: at > 0 && moreOut(flows.into.get(key) ?? [], flows.out.get(key) ?? []),
			listed: given?.i ?? named.length,
			open: data.open.has(key),
		};
	});
	const stages = nodes.length === 0 ? 0 : most(nodes.map((node) => node.stage)) + 1;
	const starts = every.filter((key) => stage.get(key) === 0);
	const first = new Set(starts);
	// A start that a link with no value enters or leaves leaves the whole first stage unknown,
	// drawn or not.
	const whole = {
		...amountOf(paths.filter((path) => first.has(path.from))),
		open: starts.some((key) => data.open.has(key)),
	};
	const nameOf = (key: string) => listed.get(key)?.node.label ?? key;
	// A node the host names that no link has, drawn or not: each named once, as it was listed.
	const linked = new Set([...keys, ...data.unseen.flatMap((one) => [one.from, one.to])]);
	const unlinked = [...listed.values()]
		.filter(({ node }) => !linked.has(node.key))
		.map(({ node }) => ({ ...node, label: node.label ?? node.key }));
	return { nodes, paths, stages, whole, unseen: data.unseen, unlinked, nameOf };
}
