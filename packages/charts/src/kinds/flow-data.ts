import { digitsOf, drawable } from "../data/clean";
import { type Reading, readingOf } from "../data/digits";
import { pairKey } from "../data/rows";
import type { Value, ValueIn } from "../data/types";
import { byText, refuseLoops } from "./flow-check";

// A flow's data: links from one node to another, each with how much went that way, and the
// nodes' names. Links are read the way rows of (from, to, value) arrive from a query: two rows
// for one pair are added up, in an order that does not hang on the order they came in. A link
// with no value, or one below zero, is a fault upstream and is not drawn; a link of zero has
// nothing to draw. Each is kept by its pair of nodes and why, before any pair is added up, so
// the picture and the summary name what they leave out. A missing value is not zero: a node a
// link with no value enters or leaves, and the path of its pair, are known only to be at least
// what their other links add up to.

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
 * was given as decimal text, and the digits each link is read by, added exactly. It is `open`
 * when a link between its two nodes had no value: then it is at least that.
 */
export type Path = Reading & { key: string; from: string; to: string; open: boolean };

/** Why a link has nothing to draw: it has no value, it is below zero, or it is zero. */
export type Why = "missing" | "below" | "zero";

/**
 * The links between one pair of nodes with nothing to draw for one reason: their key (the pair's
 * and the reason's), their two ends, why, and what they add up to, as a reader reads it (none
 * for links with no value).
 */
export type Unseen = {
	key: string;
	from: string;
	to: string;
	why: Why;
	value: Reading | undefined;
};

/** The links given, as drawn: the paths, and the links not drawn, by pair and why. */
export type Cleaned = {
	paths: Path[];
	/**
	 * The links with nothing to draw, a pair and a reason each, in code-unit order of their ends
	 * and then by why, so the order the links came in changes nothing.
	 */
	unseen: Unseen[];
	/** The nodes a link with no value enters or leaves, by key: each is at least its other links. */
	open: ReadonlySet<string>;
	/** How many links were given. */
	given: number;
	/** How many links had no value. */
	missing: number;
};

/** The order of the reasons a link is not drawn, for the links of one pair. */
const WHY_ORDER: Record<Why, number> = { missing: 0, below: 1, zero: 2 };

/** A link as read: its value as a number, or none. */
type Read = { link: FlowLink; value: Value };

/** Why a link has nothing to draw; nothing for one above zero. */
const whyNot = (value: Value): Why | undefined => {
	if (value === null) return "missing";
	if (value < 0) return "below";
	return value === 0 ? "zero" : undefined;
};

/** Some links of one pair added up, as a reader reads them. */
const readOf = (list: readonly { link: FlowLink; value: number }[]) =>
	readingOf(list.map(({ link, value }) => ({ value, digits: digitsOf(link.value) })));

/** The links of a pair with nothing to draw for one reason, as kept: with what they add up to when they have a value. */
function unseenOf(key: string, list: readonly (Read & { why: Why })[]): Unseen[] {
	const [first] = list;
	if (first === undefined) return [];
	const { link, why } = first;
	const valued = list.flatMap((one) => (one.value === null ? [] : [{ ...one, value: one.value }]));
	const value = why === "missing" ? undefined : readOf(valued);
	return [{ key, from: link.from, to: link.to, why, value }];
}

/** A pair's links above zero added up, as the path drawn between its two nodes; at least that when one of its links had no value. */
function pathOf(
	key: string,
	list: readonly { link: FlowLink; value: number }[],
	open: boolean,
): Path[] {
	const [first] = list;
	if (first === undefined) return [];
	return [{ key, from: first.link.from, to: first.link.to, open, ...readOf(list) }];
}

/**
 * The paths between nodes, each pair's links above zero added up, in code-unit order of their
 * ends; and the links with nothing to draw, kept by pair and why, in the same order.
 * Refuses a link to itself or a loop first.
 */
export function cleaned(links: readonly FlowLink[]): Cleaned {
	refuseLoops(links);
	const read: Read[] = links.map((link, i) => ({
		link,
		value: drawable(link.value, "links[#].value", i),
	}));
	const drawn = read.flatMap(({ link, value }) =>
		value !== null && value > 0 ? [{ link, value }] : [],
	);
	const undrawn = read.flatMap((one) => {
		const why = whyNot(one.value);
		return why === undefined ? [] : [{ ...one, why }];
	});
	const missing = undrawn.filter((one) => one.why === "missing").map((one) => one.link);
	const openPairs = new Set(missing.map((link) => pairKey(link.from, link.to)));
	const paths = [...Map.groupBy(drawn, ({ link }) => pairKey(link.from, link.to)).entries()]
		.flatMap(([key, list]) => pathOf(key, list, openPairs.has(key)))
		.toSorted((a, b) => byText(a.from, b.from) || byText(a.to, b.to));
	const byWhy = Map.groupBy(undrawn, (one) =>
		pairKey(one.why, pairKey(one.link.from, one.link.to)),
	);
	return {
		paths,
		unseen: [...byWhy.entries()]
			.flatMap(([key, list]) => unseenOf(key, list))
			.toSorted(
				(a, b) =>
					byText(a.from, b.from) || byText(a.to, b.to) || WHY_ORDER[a.why] - WHY_ORDER[b.why],
			),
		open: new Set(missing.flatMap((link) => [link.from, link.to])),
		given: links.length,
		missing: missing.length,
	};
}
