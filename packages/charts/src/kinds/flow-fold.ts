import { readingOf } from "../data/digits";
import { pairKey, textOrder } from "../data/rows";
import { addUp } from "../data/sum";
import { type Graph, type GraphNode, moreOut, type SizedPath } from "./flow-graph";

// When a stage has more nodes than its height has room for, the smallest of it fold into one
// node, Other, which says how many it holds. Their paths become Other's: what flowed into each
// flows into Other, and what flowed out of each flows out of Other, so every path given is still
// drawn, in a ribbon it shares. Other stands in the stage of the nodes it holds, so the paths
// still run left to right. Other, and a ribbon it shares, is known only to be at least its value
// when a node or path it holds is.

/** The graph with some stages folded, and the nodes folded away. */
export type Folded = { nodes: GraphNode[]; paths: SizedPath[]; folded: GraphNode[] };

/** The key of the node that holds the smallest of a stage. */
const otherKey = (stage: number) => pairKey("other", String(stage));

/** The nodes an Other holds, and the stage it stands in. */
type Held = { stage: number; nodes: GraphNode[] };

/** Which node each folded node now flows through: its stage's Other. */
function foldedInto(graph: Graph, most: number): Map<string, Held> {
	const held = new Map<string, Held>();
	for (const [stage, list] of Map.groupBy(graph.nodes, (node) => node.stage)) {
		if (list.length <= most) continue;
		// The largest keep their own place; ties go by key, so the same nodes fold every time.
		const ranked = list.toSorted((a, b) => b.size - a.size || textOrder(a.key, b.key));
		held.set(otherKey(stage), { stage, nodes: ranked.slice(most - 1) });
	}
	return held;
}

/** The paths with each folded end moved to its Other, those then between one pair added up. */
function pathsThrough(paths: readonly SizedPath[], moved: ReadonlyMap<string, string>) {
	const pairs = new Map<string, { from: string; to: string; list: SizedPath[] }>();
	for (const path of paths) {
		const from = moved.get(path.from) ?? path.from;
		const to = moved.get(path.to) ?? path.to;
		const key = pairKey(from, to);
		// Each pair's list is its own, made here: a path adds to it in place, so a pair of many
		// paths is not copied once a path.
		const pair = pairs.get(key) ?? { from, to, list: [] };
		pair.list.push(path);
		pairs.set(key, pair);
	}
	return [...pairs.entries()]
		.map(([key, { from, to, list }]) => {
			const { value, digits, seen } = readingOf(list);
			return { key, from, to, value, digits, seen, size: addUp(list, (path) => path.size) };
		})
		.toSorted((a, b) => textOrder(a.from, b.from) || textOrder(a.to, b.to));
}

/** Other, for the nodes it holds in one stage, from the paths that now run through it. */
function otherOf(key: string, held: Held, paths: readonly SizedPath[]) {
	const sum = (side: "from" | "to", of: "value" | "size") =>
		addUp(
			paths.filter((path) => path[side] === key),
			(path) => path[of],
		);
	const into = sum("to", "size");
	const out = sum("from", "size");
	const inward = sum("to", "value");
	const outward = sum("from", "value");
	const side = inward >= outward ? "to" : "from";
	const ends = (one: "from" | "to") => paths.filter((path) => path[one] === key);
	const { digits, seen } = readingOf(ends(side));
	return {
		key,
		label: "",
		value: Math.max(inward, outward),
		digits,
		seen,
		size: Math.max(into, out),
		into,
		out,
		flowed: { into: inward, out: outward },
		stage: held.stage,
		more: held.stage > 0 && moreOut(ends("to"), ends("from")),
		listed: Number.POSITIVE_INFINITY,
		holds: held.nodes.length,
		open: held.nodes.some((node) => node.open),
	};
}

/**
 * The graph with no more than `most` nodes in a stage (two at least): where a stage has more,
 * its largest keep their place and the rest fold into its Other, named by `name`.
 */
export function foldOf(graph: Graph, most: number, name: (count: number) => string): Folded {
	const held = foldedInto(graph, Math.max(2, most));
	const moved = new Map(
		[...held.entries()].flatMap(([key, { nodes }]) =>
			nodes.map((node) => [node.key, key] as const),
		),
	);
	const paths = pathsThrough(graph.paths, moved);
	const others = [...held.entries()].map(([key, one]) => ({
		...otherOf(key, one, paths),
		label: name(one.nodes.length),
	}));
	return {
		nodes: [...graph.nodes.filter((node) => !moved.has(node.key)), ...others],
		paths,
		folded: graph.nodes.filter((node) => moved.has(node.key)),
	};
}
