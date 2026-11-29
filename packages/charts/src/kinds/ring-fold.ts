import { readingOf } from "../data/digits";
import { otherNamed } from "../data/fold";
import { pairKey, textOrder } from "../data/rows";
import type { AllWords } from "../data/words";
import type { Path } from "./flow-data";
import { bySize, type Graph, type Named, type Open, sizeOf, thingsOf } from "./ring-graph";

// When a ring has no room for every thing (a piece too thin for a pointer, a name with no place,
// more ribbons than the picture's pixels can show), the smallest fold into one piece, Other,
// which says how many it holds. Their links become Other's, added up: what each sent to a thing
// kept is what Other sends to it, and what each received is what Other receives. What moved
// among the things it holds is then a link from Other to itself: on a chord that is kept apart
// with what stayed, on a loom it is a ribbon like any other. A host's own Other takes what folds,
// and keeps its key. A graph already folded folds again: Other takes more.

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

/**
 * How many things to try keeping as their own, most first: every one, then one fewer each time.
 * No more than `most` to begin with; and never all but one where there is no Other yet, since a
 * fold of one thing alone into an Other of its own would only rename it.
 */
function keepsOf(count: number, most: number, other: boolean): number[] {
	const first = Math.min(count, Math.max(1, most));
	if (count === 0) return [0];
	return Array.from({ length: first }, (_v, i) => first - i).filter(
		(keep) => other || first < count || keep !== count - 1,
	);
}

/**
 * A ring laid out with every thing its own piece where they fit, else with the smallest folded
 * into Other, one more at a time, until they do: what `draw` makes of the first graph it can lay
 * out. Nothing when none fits. The things are ranked by all they send and receive together, on
 * a chord and on a loom alike, so the same things fold on both.
 */
export function foldToFit<L>(
	graph: Graph,
	at: { words: Pick<AllWords, "holds" | "otherPlus">; most: number },
	draw: (folded: Graph) => L | undefined,
): L | undefined {
	const ranked = bySize(graph.things, sizeOf).map((thing) => thing.key);
	const other = graph.things.some((thing) => thing.other);
	let folded = graph;
	for (const keep of keepsOf(ranked.length, at.most, other)) {
		// Each try folds what the one before left: Other only ever takes more.
		folded = foldOf(folded, new Set(ranked.slice(0, keep)), at.words);
		const drawn = draw(folded);
		if (drawn !== undefined) return drawn;
	}
	return undefined;
}
