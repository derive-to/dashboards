import { textOrder } from "../data/rows";
import type { GraphNode, SizedPath } from "./flow-graph";

// The order of the nodes in each stage, top to bottom, chosen to keep ribbons from crossing: a
// few sweeps across the stages, each node set at the weighted middle of the nodes it is joined
// to in the stage it is read against (its barycentre), forward from the nodes it came from and
// back from the nodes it goes to. Ties keep the order the sweep before left, which starts from
// the host's own list of nodes, then the largest first, then the key: the same flow is always
// drawn in the same order, whatever order its links came in. Other is last in its stage.

/** How many times the sweeps go forward and back: a few settle a flow of a handful of stages. */
const SWEEPS = 3;

/** The first order of a stage: Other last, the host's list, the largest, then the key. */
const tie = (a: GraphNode, b: GraphNode) =>
	Number(a.holds !== undefined) - Number(b.holds !== undefined) ||
	a.listed - b.listed ||
	b.size - a.size ||
	textOrder(a.key, b.key);

/** Where each node stands in its stage, as a share of the stage's length: the middle of its place. */
function placesOf(order: readonly (readonly GraphNode[])[]): Map<string, number> {
	return new Map(
		order.flatMap((stage) => stage.map((node, i) => [node.key, (i + 0.5) / stage.length] as const)),
	);
}

/** Which ends a sweep reads a node against: the nodes it came from, or those it goes to. */
type Side = { mine: "from" | "to"; theirs: "from" | "to" };
const FORWARD: Side = { mine: "to", theirs: "from" };
const BACKWARD: Side = { mine: "from", theirs: "to" };

/** A stage sorted by each node's barycentre against the nodes it is joined to on one side. */
function sorted(
	stage: readonly GraphNode[],
	joined: ReadonlyMap<string, readonly SizedPath[]>,
	at: { places: ReadonlyMap<string, number>; side: Side },
): GraphNode[] {
	const middle = (node: GraphNode, i: number) => {
		const paths = joined.get(node.key) ?? [];
		const weight = paths.reduce((sum, path) => sum + path.size, 0);
		if (weight <= 0) return (i + 0.5) / stage.length;
		const pull = paths.reduce(
			(sum, path) => sum + path.size * (at.places.get(path[at.side.theirs]) ?? 0),
			0,
		);
		return pull / weight;
	};
	return stage
		.map((node, i) => ({ node, i, at: middle(node, i) }))
		.toSorted(
			(a, b) =>
				Number(a.node.holds !== undefined) - Number(b.node.holds !== undefined) ||
				a.at - b.at ||
				a.i - b.i,
		)
		.map(({ node }) => node);
}

/** One sweep across the stages in the order given, each stage read against the stages already swept. */
function sweep(
	order: readonly GraphNode[][],
	paths: readonly SizedPath[],
	at: { side: Side; stages: readonly number[] },
): GraphNode[][] {
	const joined = Map.groupBy(paths, (path) => path[at.side.mine]);
	const next = [...order];
	for (const s of at.stages) {
		const places = placesOf(next);
		next[s] = sorted(next[s] ?? [], joined, { places, side: at.side });
	}
	return next;
}

/** The nodes of each stage, top to bottom. */
export function orderOf(
	nodes: readonly GraphNode[],
	paths: readonly SizedPath[],
	stages: number,
): GraphNode[][] {
	const all = Array.from({ length: stages }, (_v, s) => s);
	const ahead = all.slice(1);
	const back = all.slice(0, -1).toReversed();
	let order = all.map((s) => nodes.filter((node) => node.stage === s).toSorted(tie));
	for (let n = 0; n < SWEEPS; n++) {
		order = sweep(order, paths, { side: FORWARD, stages: ahead });
		order = sweep(order, paths, { side: BACKWARD, stages: back });
	}
	return sweep(order, paths, { side: FORWARD, stages: ahead });
}
