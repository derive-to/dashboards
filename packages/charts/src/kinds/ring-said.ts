import { exactText } from "../data/digits";
import { topAsWritten } from "../data/format";
import type { Measure, NoMark } from "../data/types";
import { whyListed } from "../describe";
import type { Path, Unseen } from "./flow-data";
import type { Graph } from "./ring-graph";

// What a chord's summary and a loom's both say the same way: a link by its two things' names,
// the largest of some links, and every link with nothing to draw, by why, then the things the
// host lists that no link has.

/** A link by its two things' names: "Starter to Team". */
export const named = (graph: Graph) => (one: { from: string; to: string }) =>
	`${graph.nameOf(one.from)} to ${graph.nameOf(one.to)}`;

/** The largest of some links, as written, after a word: none of one link alone, or when the two largest read alike. */
export function largestSaid(
	graph: Graph,
	at: { links: readonly Path[]; measure: Measure; word: string },
): string | undefined {
	const top = topAsWritten(at.links, (link) => link.value, at.measure.text);
	if (top === undefined) return undefined;
	return `${at.word}: ${named(graph)(top)}, ${exactText(top.value, top.digits, at.measure)}`;
}

/** The summary's sentences of what is not drawn, by why: each link by its two things, then the things no link has. */
export function unseenSaid(graph: Graph, measure: Measure): (string | undefined)[] {
	const why = (reason: NoMark) => graph.unseen.filter((one) => one.why === reason);
	const name = named(graph);
	const valued = (one: Unseen) =>
		one.value === undefined
			? name(one)
			: `${name(one)}, ${exactText(one.value.value, one.value.digits, measure)}`;
	return [
		whyListed("none", why("none"), name),
		whyListed("below", why("below"), valued),
		whyListed("zero", why("zero"), name),
		whyListed("paths", graph.unlinked, (node) => node.label),
	];
}
