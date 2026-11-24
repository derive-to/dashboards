import { drawable } from "../data/clean";
import { pairKey } from "../data/rows";
import type { Value, ValueIn } from "../data/types";
import { byText, refuseLoops } from "./flow-check";

// A flow's data: links from one node to another, each with how much went that way, and the
// nodes' names. Links are read the way rows of (from, to, value) arrive from a query: two rows
// for one pair are added up, in an order that does not hang on the order they came in. A link
// with no value, or one below zero, is a fault upstream and is not drawn; a link of zero has
// nothing to draw. Both are counted, so the summary says what the picture leaves out.

/** An outcome a node stands for: better (kept), worse (lost), or neither. */
export type FlowTone = "good" | "bad" | "neutral";

/** How much went from one node to another, each named by its key. */
export type FlowLink<V extends ValueIn = ValueIn> = { from: string; to: string; value: V };

/** A node's name, by its key, and the outcome it stands for. A node not listed is named by its key. */
export type FlowNode = { key: string; label: string; tone?: FlowTone };

/** A flow as a host gives it: its links, and the names of its nodes. */
export type FlowData<V extends ValueIn = ValueIn> = {
	links: readonly FlowLink<V>[];
	nodes?: readonly FlowNode[];
};

/** A path drawn: its key, its two ends, and its value above zero, every link between them added up. */
export type Path = { key: string; from: string; to: string; value: number };

/** The links given, as drawn: the paths, and how many links were not drawn, and why. */
export type Cleaned = {
	paths: Path[];
	/** How many links were given. */
	given: number;
	/** How many had no value, or one below zero. */
	missing: number;
	/** How many had a value of zero, with nothing else between their two nodes. */
	zero: number;
};

/** The links between one pair of nodes, with a value to add up: their ends, and their values. */
type Pair = { from: string; to: string; values: number[] };

/** The sum of some values, smallest first, so the sum is the same in whatever order they came. */
const sumOf = (values: readonly number[]) =>
	values.toSorted((a, b) => a - b).reduce((sum, value) => sum + value, 0);

/** A link's value as drawn: none when it is missing, or below zero, which no flow can be. */
function drawnOf(link: FlowLink, i: number): Value {
	const value = drawable(link.value, "links[#].value", i);
	return value !== null && value >= 0 ? value : null;
}

/** The links with a value, by the pair of nodes they run between, in the order the pairs came. */
function pairsOf(links: readonly FlowLink[]): { pairs: Map<string, Pair>; missing: number } {
	const pairs = new Map<string, Pair>();
	let missing = 0;
	for (const [i, link] of links.entries()) {
		const value = drawnOf(link, i);
		const key = pairKey(link.from, link.to);
		const pair = pairs.get(key) ?? { from: link.from, to: link.to, values: [] };
		if (value === null) missing += 1;
		else pairs.set(key, { ...pair, values: [...pair.values, value] });
	}
	return { pairs, missing };
}

/**
 * The paths between nodes, each pair's links added up, in code-unit order of their ends; and
 * how many links had nothing to draw. Refuses a link to itself or a loop first.
 */
export function cleaned(links: readonly FlowLink[]): Cleaned {
	refuseLoops(links);
	const { pairs, missing } = pairsOf(links);
	const summed = [...pairs.entries()].map(([key, pair]) => ({
		key,
		from: pair.from,
		to: pair.to,
		value: sumOf(pair.values),
		rows: pair.values.length,
	}));
	const paths = summed
		.filter((pair) => pair.value > 0)
		.toSorted((a, b) => byText(a.from, b.from) || byText(a.to, b.to))
		.map(({ key, from, to, value }) => ({ key, from, to, value }));
	return {
		paths,
		given: links.length,
		missing,
		zero: summed.filter((pair) => pair.value <= 0).reduce((sum, pair) => sum + pair.rows, 0),
	};
}
