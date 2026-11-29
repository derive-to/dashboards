import { digitsOf, drawable } from "../data/clean";
import { byKey, byPair, type PairWords, pairKey, refuseTwins, textOrder } from "../data/rows";
import { type Toned, type ValueIn, whyNoMark } from "../data/types";
import type { FlowLink, Path, Unseen } from "./flow-data";

// A chord's data, and a loom's: links from one thing to another, each with how much went that
// way, and the things' names and colours. They are a flow's links, read the way rows of (from,
// to, value) arrive from a query, with two differences a ring allows and stages do not: a link
// may run back the way another came (A to B and B to A are two links), and a thing may link to
// itself (what stayed). Two links for one from and to are still refused, both named, since a
// query that repeats a pair would otherwise be added up in silence. A link with no value, or one
// of zero or below, has nothing to draw: each is kept by its two ends and why, so the words and
// the reader's table say what the picture leaves out. A missing value is not zero.

/** A thing on the ring, by its key: its name, and the colour it asks for. One not listed is named by its key. */
export type ChordNode = { key: string; label?: string } & Toned;

/** A chord or a loom as a host gives it: its links, and its things' names, colours and order. */
export type ChordData<V extends ValueIn = ValueIn> = {
	links: readonly FlowLink<V>[];
	/** Names, colours and the order round the ring. Left out: by size, largest first. */
	nodes?: readonly ChordNode[];
};

/** A thing as listed, named: by the host, else by its key. */
export type Listed = ChordNode & { label: string };

/** The links given, as read: those above zero, those with nothing to draw and why, and the things listed. */
export type Cleaned = {
	/** The links above zero, those from a thing to itself among them, in code-unit order of their ends. */
	links: Path[];
	/** The links with nothing to draw, in the same order, so the order they came in changes nothing. */
	unseen: Unseen[];
	nodes: Listed[];
	/** How many links were given, and how many had no value. */
	given: number;
	missing: number;
};

/** Two links of one from and to are twins: a ribbon is found by its two ends, in that order. */
const LINKS = byPair<FlowLink>("links", {
	names: (link) => [link.from, link.to],
	words: {
		expected: "one link for each from and to",
		first: (from, to) => `already goes from "${from}" to "${to}"`,
	} satisfies PairWords,
});

/** Code-unit order of two links' ends. */
const byEnds = (a: { from: string; to: string }, b: { from: string; to: string }) =>
	textOrder(a.from, b.from) || textOrder(a.to, b.to);

/**
 * The links and the things listed, read: two things of one key and two links of one from and to
 * refused first, then each value read at its own path.
 */
export function cleaned(given: ChordData): Cleaned {
	const nodes = (given.nodes ?? []).map((node) => ({ ...node, label: node.label ?? node.key }));
	refuseTwins(nodes, byKey("nodes", "node"));
	refuseTwins(given.links, LINKS);
	const read = given.links.map((link, i) => {
		const value = drawable(link.value, "links[#].value", i);
		const ends = { key: pairKey(link.from, link.to), from: link.from, to: link.to };
		return { ends, value, digits: digitsOf(link.value) };
	});
	const links = read.flatMap(({ ends, value, digits }) =>
		value !== null && value > 0 ? [{ ...ends, value, digits }] : [],
	);
	const unseen = read.flatMap(({ ends, value, digits }) => {
		const why = whyNoMark(value);
		if (why === undefined) return [];
		return [{ ...ends, why, value: value === null ? undefined : { value, digits } }];
	});
	return {
		links: links.toSorted(byEnds),
		unseen: unseen.toSorted(byEnds),
		nodes,
		given: given.links.length,
		missing: unseen.filter((one) => one.why === "none").length,
	};
}
