import { digitsOf, drawable } from "../data/clean";
import type { Reading } from "../data/digits";
import { byPair, type PairWords, pairKey, refuseTwins } from "../data/rows";
import type { Value, ValueIn } from "../data/types";
import { byText, refuseLoops } from "./flow-check";

// A flow's data: links from one node to another, each with how much went that way, and the
// nodes' names. Links are read the way rows of (from, to, value) arrive from a query, one a pair
// of nodes: two for one pair are refused, both named, as a stack's long rows are, since a query
// that repeats a pair (a join that fans out) would otherwise be added up in silence. A link with
// no value, or one below zero, is a fault upstream and is not drawn; a link of zero has nothing
// to draw. Each is kept by its pair of nodes and why, so the picture and the summary name what
// they leave out. A missing value is not zero: a node a link with no value enters or leaves is
// known only to be at least what its other links add up to.

/** An outcome a node stands for: better (kept), worse (lost), or neither. */
export type FlowTone = "good" | "bad" | "neutral";

/** How much went from one node to another, each named by its key. */
export type FlowLink<V extends ValueIn = ValueIn> = { from: string; to: string; value: V };

/**
 * A node's name, by its key, and the outcome it stands for. A node not listed, or listed with no
 * name (only for its outcome), is named by its key.
 */
export type FlowNode = { key: string; label?: string; tone?: FlowTone };

/** A flow as a host gives it: its links, and the names of its nodes. */
export type FlowData<V extends ValueIn = ValueIn> = {
	links: readonly FlowLink<V>[];
	nodes?: readonly FlowNode[];
};

/**
 * A path drawn: its key, its two ends, and its value above zero, read as a reader reads it
 * (`Reading`): its digits when it was given as decimal text.
 */
export type Path = Reading & { key: string; from: string; to: string };

/** Why a link has nothing to draw: it has no value, it is below zero, or it is zero. */
export type Why = "missing" | "below" | "zero";

/**
 * A link with nothing to draw: its key (its pair's), its two ends, why, and its value, as a
 * reader reads it (none for a link with no value).
 */
export type Unseen = {
	key: string;
	from: string;
	to: string;
	why: Why;
	value: Reading | undefined;
};

/** The links given, as drawn: the paths, and the links not drawn, each with why. */
export type Cleaned = {
	paths: Path[];
	/** The links with nothing to draw, in code-unit order of their ends, so the order the links came in changes nothing. */
	unseen: Unseen[];
	/** The nodes a link with no value enters or leaves, by key: each is at least its other links. */
	open: ReadonlySet<string>;
	/** How many links were given. */
	given: number;
	/** How many links had no value. */
	missing: number;
};

/** Two links of one pair are twins: a path is found by its two ends (its ribbon, its stop, a host's `onSelect`). */
export const FLOW_LINKS: PairWords = {
	expected: "one link for each pair of nodes",
	first: (from, to) => `already goes from "${from}" to "${to}"`,
};

const LINKS = byPair<FlowLink>("links", {
	names: (link) => [link.from, link.to],
	words: FLOW_LINKS,
});

/** Why a link has nothing to draw; nothing for one above zero. */
const whyNot = (value: Value): Why | undefined => {
	if (value === null) return "missing";
	if (value < 0) return "below";
	return value === 0 ? "zero" : undefined;
};

/** Code-unit order of two links' ends: the order paths and links not drawn are kept in. */
const byEnds = (a: { from: string; to: string }, b: { from: string; to: string }) =>
	byText(a.from, b.from) || byText(a.to, b.to);

/**
 * The paths between nodes, a link above zero each, and the links with nothing to draw, each
 * with why, both in code-unit order of their ends. Refuses a link to itself, a loop, and two
 * links of one pair first.
 */
export function cleaned(links: readonly FlowLink[]): Cleaned {
	refuseLoops(links);
	refuseTwins(links, LINKS);
	const read = links.map((link, i) => {
		const value = drawable(link.value, "links[#].value", i);
		const ends = { key: pairKey(link.from, link.to), from: link.from, to: link.to };
		return { ends, value, digits: digitsOf(link.value) };
	});
	const paths = read.flatMap(({ ends, value, digits }) =>
		value !== null && value > 0 ? [{ ...ends, value, digits }] : [],
	);
	const unseen = read.flatMap(({ ends, value, digits }) => {
		const why = whyNot(value);
		if (why === undefined) return [];
		return [{ ...ends, why, value: value === null ? undefined : { value, digits } }];
	});
	const missing = unseen.filter((one) => one.why === "missing");
	return {
		paths: paths.toSorted(byEnds),
		unseen: unseen.toSorted(byEnds),
		open: new Set(missing.flatMap((one) => [one.from, one.to])),
		given: links.length,
		missing: missing.length,
	};
}
