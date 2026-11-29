import { type Reading, readingOf } from "../data/digits";
import { isOther, rankable, textOrder } from "../data/rows";
import type { Toned } from "../data/types";
import type { RingEnd, RingPiece } from "../marks/ring";
import type { Path, Unseen } from "./flow-data";
import type { Cleaned, Listed } from "./ring-data";

// What a chord and a loom are both drawn from: the things a ring's pieces stand for, each with
// what it sends and what it receives, and the links between them. Worked out once, before any
// room is known, so the words and the picture read the same numbers. On a chord a link from a
// thing to itself is no movement between things: it is kept apart, counted in no piece, and said
// in the words. On a loom it is a link like any other, from the thing as it was to the thing as
// it is. A thing a link with no value leaves is known only to have sent at least what its other
// links add up to, and one such a link reaches only to have received at least that: a missing
// value is not zero.

/** The things a link with no value leaves, and those one reaches, by key. */
export type Open = { sent: ReadonlySet<string>; received: ReadonlySet<string> };

/** What a thing is, whatever moves: its key and name, the colour it asks for, and its place in the host's list. */
export type Named = {
	key: string;
	label: string;
	/** The colour it asks for: its own, or its palette place. */
	tint: Toned;
	/** Its place in the host's list of nodes; after every listed one when it is not listed. */
	listed: number;
	/** Whether it is Other: drawn last, in the quiet grey, and never ranked. */
	other: boolean;
	/** The things an Other holds, as they were before they folded into it: none for a thing of its own. */
	holds: readonly Thing[];
	/** A host's own Other's name, before how many it holds is counted in it; none for an Other the chart makes. */
	own?: string | undefined;
};

/** A thing on a ring: what it is, all it sends and all it receives, each as a reader adds it up. */
export type Thing = Named & {
	sent: Reading;
	received: Reading;
	/** Whether a link with no value leaves it, or reaches it: it then sent, or received, at least what is said. */
	open: { sent: boolean; received: boolean };
};

/** The things and what moves among them. */
export type Graph = {
	/** Every thing a link drawn leaves or reaches. */
	things: Thing[];
	/** The links drawn, each above zero, in code-unit order of their ends. */
	links: Path[];
	/** On a chord, the links from a thing to itself, above zero: not drawn. None on a loom. */
	stays: Path[];
	/** Whether a link from a thing to itself is kept apart from the links drawn (a chord's). */
	apart: boolean;
	open: Open;
	unseen: readonly Unseen[];
	/** The things the host lists that no link has. */
	unlinked: readonly Listed[];
	nameOf: (key: string) => string;
	/** How many links were given, and how many had no value. */
	given: number;
	missing: number;
};

/** A piece of a ring as laid out: the thing it stands for, the key its marks and its stop carry, and where it is. */
export type Piece = { key: string; thing: Thing; arc: RingPiece };

/** A ribbon as laid out: its link, its two pieces, and its two ends. */
export type Ribbon = {
	link: Path;
	from: Piece;
	to: Piece;
	source: RingEnd;
	target: RingEnd;
};

/** How much a thing sends and receives together: what a chord's piece is as long as. */
export const sizeOf = (thing: Thing) => thing.sent.value + thing.received.value;

/** Things with what each sends and receives by some links, in the order given. */
export function thingsOf(named: readonly Named[], links: readonly Path[], open: Open): Thing[] {
	const out = Map.groupBy(links, (link) => link.from);
	const into = Map.groupBy(links, (link) => link.to);
	return named.map((one) => ({
		...one,
		sent: readingOf(out.get(one.key) ?? []),
		received: readingOf(into.get(one.key) ?? []),
		open: { sent: open.sent.has(one.key), received: open.received.has(one.key) },
	}));
}

/**
 * Things in the order they stand in, round a ring or down a side: as the host lists them, then
 * those it does not list by size, largest first, ties by key, so the same things in any order
 * draw alike; Other last.
 */
export const inOrder = (things: readonly Thing[], size: (thing: Thing) => number): Thing[] =>
	things.toSorted(
		(a, b) =>
			Number(a.other) - Number(b.other) ||
			a.listed - b.listed ||
			size(b) - size(a) ||
			textOrder(a.key, b.key),
	);

/** The things that may be ranked, largest first by a size, ties by key: Other is what was left over. */
export const bySize = (things: readonly Thing[], size: (thing: Thing) => number): Thing[] =>
	rankable(things).toSorted((a, b) => size(b) - size(a) || textOrder(a.key, b.key));

/** The things a link with no value leaves, and those one reaches. */
const openOf = (unseen: readonly Unseen[]): Open => {
	const missing = unseen.filter((one) => one.why === "none");
	return {
		sent: new Set(missing.map((one) => one.from)),
		received: new Set(missing.map((one) => one.to)),
	};
};

/**
 * A thing by its key, as the host lists it (its name, colour and place in the list) or, not
 * listed, named by its key after every listed one; Other where its name is the host's word for it.
 */
function namedOf(
	key: string,
	at: { given: { node: Listed; i: number } | undefined; after: number; other: string },
): Named {
	const { node, i } = at.given ?? { node: { key, label: key }, i: at.after };
	const { label, slot, color } = node;
	const other = isOther(node, at.other);
	return {
		key,
		label,
		tint: { ...(slot === undefined ? {} : { slot }), ...(color === undefined ? {} : { color }) },
		listed: i,
		other,
		holds: [],
		...(other ? { own: label } : {}),
	};
}

/**
 * The things and links a ring is drawn from. `apart` keeps a link from a thing to itself out of
 * the links drawn (a chord); `other` is the host's own word for Other, which a thing so named is.
 */
export function graphOf(data: Cleaned, at: { apart: boolean; other: string }): Graph {
	const links = at.apart ? data.links.filter((link) => link.from !== link.to) : data.links;
	const stays = at.apart ? data.links.filter((link) => link.from === link.to) : [];
	const listed = new Map(data.nodes.map((node, i) => [node.key, { node, i }]));
	const keys = [...new Set(links.flatMap((link) => [link.from, link.to]))].toSorted(textOrder);
	const named = keys.map((key) =>
		namedOf(key, { given: listed.get(key), after: data.nodes.length, other: at.other }),
	);
	const open = openOf(data.unseen);
	// A thing a link with nothing to draw names is said with that link: it is not one no link has.
	const linked = new Set([...data.links, ...data.unseen].flatMap((link) => [link.from, link.to]));
	return {
		things: thingsOf(named, links, open),
		links,
		stays,
		apart: at.apart,
		open,
		unseen: data.unseen,
		unlinked: data.nodes.filter((node) => !linked.has(node.key)),
		nameOf: (key) => listed.get(key)?.node.label ?? key,
		given: data.given,
		missing: data.missing,
	};
}
