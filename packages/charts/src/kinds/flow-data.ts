import { digitsOf, drawable } from "../data/clean";
import { type Reading, readingOf } from "../data/digits";
import { pairKey } from "../data/rows";
import type { Value, ValueIn } from "../data/types";
import { byText, refuseLoops } from "./flow-check";

// A flow's data: links from one node to another, each with how much went that way, and the
// nodes' names. Links are read the way rows of (from, to, value) arrive from a query: two rows
// for one pair are added up, in an order that does not hang on the order they came in. A link
// with no value, or one below zero, is a fault upstream and is not drawn; a link of zero has
// nothing to draw. Each is counted by itself, by why, before any pair is added up, so the
// summary says what the picture leaves out.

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

/**
 * A path drawn: its key, its two ends, and its value above zero, every link between them added
 * up, read as a reader reads it (`Reading`): that sum's digits, added exactly, when every link
 * was given as decimal text, and the digits each link is read by, added exactly.
 */
export type Path = Reading & { key: string; from: string; to: string };

/** The links given, as drawn: the paths, and how many links were not drawn, and why. */
export type Cleaned = {
	paths: Path[];
	/** How many links were given. */
	given: number;
	/** How many links had no value. */
	missing: number;
	/** How many had a value below zero, which no flow can be. */
	below: number;
	/** How many had a value of zero, whatever else ran between their two nodes. */
	zero: number;
};

/** The links between one pair of nodes, with a value to add up: their ends, and their values and digits. */
type Pair = { from: string; to: string; values: number[]; digits: (string | undefined)[] };

/** Why a link with no value above zero is not drawn: it has none, it is below zero, or zero. */
const whyNot = (value: Value) => (value === null ? "missing" : value < 0 ? "below" : "zero");

/**
 * The links above zero, by the pair of nodes they run between, in the order the pairs came;
 * and how many links were not drawn, each counted by itself, by why.
 */
function pairsOf(links: readonly FlowLink[]) {
	const pairs = new Map<string, Pair>();
	const counts = { missing: 0, below: 0, zero: 0 };
	for (const [i, link] of links.entries()) {
		const value = drawable(link.value, "links[#].value", i);
		if (value === null || value <= 0) {
			counts[whyNot(value)] += 1;
			continue;
		}
		const key = pairKey(link.from, link.to);
		const pair = pairs.get(key) ?? { from: link.from, to: link.to, values: [], digits: [] };
		// The pair's lists are its own, made here: each link adds to them in place, so a pair of
		// many links is not copied once a link.
		pair.values.push(value);
		pair.digits.push(digitsOf(link.value));
		pairs.set(key, pair);
	}
	return { pairs, ...counts };
}

/**
 * The paths between nodes, each pair's links above zero added up, in code-unit order of their
 * ends; and how many links had nothing to draw, by why. Refuses a link to itself or a loop first.
 */
export function cleaned(links: readonly FlowLink[]): Cleaned {
	refuseLoops(links);
	const { pairs, ...counts } = pairsOf(links);
	const paths = [...pairs.entries()]
		.map(([key, pair]) => ({
			key,
			from: pair.from,
			to: pair.to,
			...readingOf(pair.values.map((value, i) => ({ value, digits: pair.digits[i] }))),
		}))
		.toSorted((a, b) => byText(a.from, b.from) || byText(a.to, b.to));
	return { paths, given: links.length, ...counts };
}
