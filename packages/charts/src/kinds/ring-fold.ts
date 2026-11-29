import { readingOf } from "../data/digits";
import { otherNamed } from "../data/fold";
import { pairKey, textOrder } from "../data/rows";
import type { AllWords } from "../data/words";
import type { Path } from "./flow-data";
import { type Graph, type Named, type Open, thingsOf } from "./ring-graph";

// When a ring has no room for every thing (a piece too thin for a pointer, a name with no place),
// the smallest fold into one piece, Other, which says how many it holds. Their links become
// Other's, added up: what each sent to a thing kept is what Other sends to it, and what each
// received is what Other receives. What moved among the things it holds is then a link from
// Other to itself: on a chord that is kept apart with what stayed, on a loom it is a ribbon like
// any other. A host's own Other takes what folds, and keeps its key. A graph already folded
// folds again: Other takes more.

/** Some links with each end moved by a map, those then of one from and to added up as a reader adds them. */
function summed(links: readonly Path[], moved: ReadonlyMap<string, string>): Path[] {
	const pairs = new Map<string, { from: string; to: string; list: Path[] }>();
	for (const link of links) {
		const from = moved.get(link.from) ?? link.from;
		const to = moved.get(link.to) ?? link.to;
		const key = pairKey(from, to);
		// Each pair's list is its own, made here: a link adds to it in place, so a pair of many
		// links is not copied once a link.
		const pair = pairs.get(key) ?? { from, to, list: [] };
		pair.list.push(link);
		pairs.set(key, pair);
	}
	return [...pairs.entries()]
		.map(([key, { from, to, list }]) => {
			const { value, digits, seen } = readingOf(list);
			return { key, from, to, value, digits, seen };
		})
		.toSorted((a, b) => textOrder(a.from, b.from) || textOrder(a.to, b.to));
}

/** Some keys, each moved by a map. */
const movedSet = (keys: ReadonlySet<string>, moved: ReadonlyMap<string, string>) =>
	new Set([...keys].map((key) => moved.get(key) ?? key));

/** The things a link with no value leaves or reaches, each folded thing's now Other's. */
const openThrough = (open: Open, moved: ReadonlyMap<string, string>): Open => ({
	sent: movedSet(open.sent, moved),
	received: movedSet(open.received, moved),
});

/**
 * The graph with only the things of `keep`, and Other, as its own: every other thing folded into
 * Other (the host's first, else one the chart makes), named for how many it holds. The graph
 * itself when nothing folds.
 */
export function foldOf(
	graph: Graph,
	keep: ReadonlySet<string>,
	words: Pick<AllWords, "holds" | "otherPlus">,
): Graph {
	const going = graph.things.filter((thing) => !thing.other && !keep.has(thing.key));
	if (going.length === 0) return graph;
	const into = graph.things.find((thing) => thing.other);
	const holds = [...(into?.holds ?? []), ...going];
	const host =
		into?.own === undefined ? undefined : { key: into.key, label: into.own, ...into.tint };
	const { key, label, tint } = otherNamed(host, holds.length, words);
	const other: Named = {
		key,
		label,
		tint,
		// After every thing the host lists: a number a sort reads, never one a picture holds.
		listed: Number.MAX_SAFE_INTEGER,
		other: true,
		holds,
		own: into?.own,
	};
	const moved = new Map(going.map((thing) => [thing.key, key]));
	const all = summed([...graph.links, ...graph.stays], moved);
	const links = graph.apart ? all.filter((link) => link.from !== link.to) : all;
	const open = openThrough(graph.open, moved);
	const kept = graph.things.filter((thing) => thing !== into && !moved.has(thing.key));
	return {
		...graph,
		things: thingsOf([...kept, other], links, open),
		links,
		stays: graph.apart ? all.filter((link) => link.from === link.to) : [],
		open,
	};
}
