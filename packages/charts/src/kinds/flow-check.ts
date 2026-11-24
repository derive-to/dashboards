import { ChartInputError } from "../data/input-error";

// What is wrong with a flow beyond its shape, which the shared input check refuses first: two
// nodes that name one key, and a link from a node to itself or links that run round in a loop,
// which have no stage to stand in and so are refused by the link that closes the loop. Values
// are checked as they are read (`drawable`), where their path is.

/** Refuses nodes of which two share a key: a link names its ends by key, so a key names one node. */
export function refuseTwins(nodes: readonly { key: string }[] = []): void {
	const first = new Map<string, number>();
	for (const [i, { key }] of nodes.entries()) {
		const before = first.get(key);
		if (before !== undefined)
			throw new ChartInputError(
				`nodes[${String(i)}].key`,
				`Expected a key no other node has; nodes[${String(before)}] has "${key}".`,
			);
		first.set(key, i);
	}
}

/** A link's two ends, by key. */
type Ends = { from: string; to: string };

/** Code-unit order of two texts: the same everywhere, whatever the locale. */
export const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Each node's next nodes, each list in code-unit order and each once. */
function nextOf(links: readonly Ends[]): Map<string, string[]> {
	const next = new Map<string, Set<string>>();
	// Each node's set is its own, made here: a link adds to it in place, so a node of many
	// links is not copied once a link.
	for (const { from, to } of links) next.set(from, (next.get(from) ?? new Set()).add(to));
	return new Map([...next.entries()].map(([key, tos]) => [key, [...tos].toSorted(byText)]));
}

/** The first link, by a walk in code-unit order, that leads back to a node it came through. */
function loopOf(links: readonly Ends[]): Ends | undefined {
	const next = nextOf(links);
	// A node on the walk now, and a node walked from with no way back to it.
	const walking = new Set<string>();
	const done = new Set<string>();
	const walk = (key: string): Ends | undefined => {
		if (done.has(key)) return undefined;
		walking.add(key);
		for (const to of next.get(key) ?? []) {
			if (walking.has(to)) return { from: key, to };
			const found = walk(to);
			if (found !== undefined) return found;
		}
		walking.delete(key);
		done.add(key);
		return undefined;
	};
	for (const key of [...next.keys()].toSorted(byText)) {
		const found = walk(key);
		if (found !== undefined) return found;
	}
	return undefined;
}

/**
 * Refuses a link from a node to itself, and links that run in a loop, naming the link that
 * closes it by its place in the list. Every link counts, with a value or not: a loop is in the
 * shape of the data, not in its numbers.
 */
export function refuseLoops(links: readonly Ends[]): void {
	const self = links.findIndex((link) => link.from === link.to);
	const own = links[self];
	if (own !== undefined)
		throw new ChartInputError(
			`links[${String(self)}]`,
			`A link from "${own.from}" to itself. A flow runs from one node to another.`,
		);
	const loop = loopOf(links);
	if (loop === undefined) return;
	const at = links.findIndex((link) => link.from === loop.from && link.to === loop.to);
	throw new ChartInputError(
		`links[${String(at)}]`,
		`The link from "${loop.from}" to "${loop.to}" closes a loop. A flow runs one way, stage by stage.`,
	);
}
