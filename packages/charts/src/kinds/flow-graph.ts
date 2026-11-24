import { digitsSum } from "../data/digits";
import { shareOf } from "../data/shares";
import { addUp } from "../data/sum";
import { byText } from "./flow-check";
import type { Cleaned, FlowNode, FlowTone, Path } from "./flow-data";

// A flow as a graph of stages: each node's stage is its longest path from a node nothing flows
// into, so every path runs left to right; each node's throughput is the larger of what flows
// in and what flows out. Worked out once from the paths drawn, before any room is known, so the
// summary and the picture read the same numbers. Sizes are values over the largest path's, so a
// flow of tiny numbers lays out as well as one of huge ones; a share is of values where a number
// holds them, as a reader works it out (`shareBy`).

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
	/** Its throughput's digits, added exactly, when every path of that side has them. */
	digits?: string | undefined;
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

/**
 * The graph: its nodes, its paths, how many stages, and the whole of the first stage as a size,
 * which every share is of: sizes, not values, so values whose sum is past what a number holds
 * still share it truly.
 */
export type Graph = { nodes: GraphNode[]; paths: SizedPath[]; stages: number; whole: Amount };

/** An amount as a value and as a size: what a share is worked out from. */
export type Amount = {
	value: number;
	size: number;
	/** The values it adds up, when they are known: a share of it is then worked out from them. */
	of?: readonly number[];
};

/**
 * A part's share of a whole: of their values, as a reader works it out, when a number holds the
 * whole's value; else of their sizes, which never pass what a number holds.
 */
export function shareBy(part: Amount, whole: Amount): number | null {
	if (!Number.isFinite(part.value)) return shareOf([whole.size])(part.size);
	if (whole.of !== undefined) return shareOf(whole.of)(part.value);
	return Number.isFinite(whole.value)
		? shareOf([whole.value])(part.value)
		: shareOf([whole.size])(part.size);
}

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
				addUp(list, (path) => path[of]),
			]),
		);
	const digits = (side: "from" | "to") =>
		new Map(
			[...Map.groupBy(paths, (path) => path[side]).entries()].map(([key, list]) => [
				key,
				digitsSum(list.map((path) => path.digits)),
			]),
		);
	return {
		into: sums("to", "value"),
		out: sums("from", "value"),
		intoSize: sums("to", "size"),
		outSize: sums("from", "size"),
		intoDigits: digits("to"),
		outDigits: digits("from"),
	};
}

/** What passes through a node: its throughput in value and in size, and what flows in and out. */
function throughOf(key: string, flows: ReturnType<typeof flowsOf>) {
	const into = flows.intoSize.get(key) ?? 0;
	const out = flows.outSize.get(key) ?? 0;
	const inward = flows.into.get(key) ?? 0;
	const outward = flows.out.get(key) ?? 0;
	return {
		value: Math.max(inward, outward),
		digits: (inward >= outward ? flows.intoDigits : flows.outDigits).get(key),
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
	const whole = {
		value: addUp(first, (node) => node.value),
		size: addUp(first, (node) => node.size),
		of: paths.filter((path) => starts.has(path.from)).map((path) => path.value),
	};
	return { nodes, paths, stages, whole };
}
