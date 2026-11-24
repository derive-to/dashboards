import { byText } from "./flow-check";
import type { Cleaned, FlowNode, FlowTone, Path } from "./flow-data";

// A flow as a graph of stages: each node's stage is its longest path from a node nothing flows
// into, so every path runs left to right; each node's throughput is the larger of what flows
// in and what flows out. Worked out once from the paths drawn, before any room is known, so the
// summary and the picture read the same numbers. Sizes are values over the largest path's, so a
// flow of tiny numbers lays out as well as one of huge ones.

/** A path with its size: its value over the largest path's. */
export type SizedPath = Path & { size: number };

/** A node of the graph, as it is laid out and said. */
export type GraphNode = {
	key: string;
	label: string;
	tone?: FlowTone | undefined;
	/** Its throughput: the larger of what flows in and what flows out, and that as a size. */
	value: number;
	size: number;
	/** What flows in and out, as sizes. */
	into: number;
	out: number;
	stage: number;
	/** Its place in the host's list of nodes, for a tie; after every listed node when it is not listed. */
	listed: number;
	/** For the node that holds the smallest of a stage: how many it holds. */
	holds?: number;
};

/** The graph: its nodes, its paths, how many stages, and the whole of the first stage. */
export type Graph = { nodes: GraphNode[]; paths: SizedPath[]; stages: number; total: number };

/** The sum of some numbers, smallest first, so it is the same in whatever order they came. */
export const sumOf = (values: readonly number[]) =>
	values.toSorted((a, b) => a - b).reduce((sum, value) => sum + value, 0);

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

/** What flows into and out of each node, in values and in sizes. */
function flowsOf(paths: readonly SizedPath[]) {
	const sums = (side: "from" | "to", of: "value" | "size") =>
		new Map(
			[...Map.groupBy(paths, (path) => path[side]).entries()].map(([key, list]) => [
				key,
				sumOf(list.map((path) => path[of])),
			]),
		);
	return {
		into: sums("to", "value"),
		out: sums("from", "value"),
		intoSize: sums("to", "size"),
		outSize: sums("from", "size"),
	};
}

/** What passes through a node: its throughput in value and in size, and what flows in and out. */
function throughOf(key: string, flows: ReturnType<typeof flowsOf>) {
	const into = flows.intoSize.get(key) ?? 0;
	const out = flows.outSize.get(key) ?? 0;
	return {
		value: Math.max(flows.into.get(key) ?? 0, flows.out.get(key) ?? 0),
		size: Math.max(into, out),
		into,
		out,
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
	const first = nodes.filter((node) => node.stage === 0).map((node) => node.value);
	const stages = nodes.length === 0 ? 0 : Math.max(...nodes.map((node) => node.stage)) + 1;
	return { nodes, paths, stages, total: sumOf(first) };
}
