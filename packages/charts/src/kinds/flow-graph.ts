import { type Reading, readingOf } from "../data/digits";
import { type Share, shareOf } from "../data/shares";
import { addUp } from "../data/sum";
import { byText } from "./flow-check";
import type { Cleaned, FlowNode, FlowTone, Path } from "./flow-data";

// A flow as a graph of stages: each node's stage is its longest path from a node nothing flows
// into, so every path runs left to right; each node's throughput is the larger of what flows
// in and what flows out. Worked out once from the paths drawn, before any room is known, so the
// summary and the picture read the same numbers. Sizes are values over the largest path's, so a
// flow of tiny numbers lays out as well as one of huge ones; a share is of the values, as a
// reader works it out from the digits they read (`shareOf`).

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
	/** Its place in the host's list of nodes, for a tie; after every listed node when it is not listed. */
	listed: number;
	/** For the node that holds the smallest of a stage: how many it holds. */
	holds?: number;
};

/** The graph: its nodes, its paths, how many stages, and the whole of the first stage, which every share is of. */
export type Graph = { nodes: GraphNode[]; paths: SizedPath[]; stages: number; whole: Amount };

/**
 * A whole as a value and as a size, and a part's share of it: worked out from the values it adds
 * up, as a reader works it out, so values whose sum is past what a number holds still share it
 * truly.
 */
export type Amount = { value: number; size: number; share: Share };

/** A whole of some values, and their sizes: what a share of it is worked out by. */
export const amountOf = (of: readonly (Reading & { size: number })[]): Amount => ({
	value: addUp(of, (one) => one.value),
	size: addUp(of, (one) => one.size),
	share: shareOf(of),
});

/** Each node's stage: its longest path from a node nothing flows into. */
function stagesOf(keys: readonly string[], paths: readonly Path[]): Map<string, number> {
	const waiting = new Map(keys.map((key) => [key, 0]));
	for (const { to } of paths) waiting.set(to, (waiting.get(to) ?? 0) + 1);
	const next = Map.groupBy(paths, (path) => path.from);
	const stage = new Map(keys.map((key) => [key, 0]));
	const ready = keys.filter((key) => waiting.get(key) === 0);
	for (let key = ready.shift(); key !== undefined; key = ready.shift()) {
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
	const largest = Math.max(0, ...data.paths.map((path) => path.value));
	const paths = data.paths.map((path) => ({ ...path, size: path.value / largest }));
	const keys = [...new Set(paths.flatMap((path) => [path.from, path.to]))].toSorted(byText);
	const stage = stagesOf(keys, paths);
	const flows = flowsOf(paths);
	const listed = new Map(named.map((node, i) => [node.key, { node, i }]));
	const nodes = keys.map((key): GraphNode => {
		const given = listed.get(key);
		return {
			key,
			label: given?.node.label ?? key,
			tone: given?.node.tone,
			...throughOf(key, flows),
			stage: stage.get(key) ?? 0,
			listed: given?.i ?? named.length,
		};
	});
	const first = nodes.filter((node) => node.stage === 0);
	const stages = nodes.length === 0 ? 0 : Math.max(...nodes.map((node) => node.stage)) + 1;
	const starts = new Set(first.map((node) => node.key));
	const whole = amountOf(paths.filter((path) => starts.has(path.from)));
	return { nodes, paths, stages, whole };
}
