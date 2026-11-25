import { exactText } from "../data/digits";
import type { Percent } from "../data/format";
import type { Env, Measure, Unseen as Reason } from "../data/types";
import type { AllWords } from "../data/words";
import { firstFew, whySaid } from "../describe";
import { type UnseenThing, unseenLine, unseenLines } from "../marks/more";
import { lazyRow } from "../scene/lazy";
import type { SceneNode, UnseenRow } from "../scene/types";
import type { Unseen, Why } from "./flow-data";
import type { Graph } from "./flow-graph";

// The links a flow does not draw, and the nodes the host names that no link has, named wherever
// a reader is told of the flow: on the line under the plot, in the summary, and as rows of the
// reader's table after the stops. A link is named by the names of its two nodes and why; a node
// no path drawn reaches is named in the names of the links that reach it. Each reason is a group
// of its own, in the words every kind names it by (`unseenLine`): no value, below zero, zero, and
// no paths for a node no link has, so a misspelt key is seen beside the node drawn under its own
// key, and a fixed list of nodes may name one a period has no rows for. The flow writes no share
// of a node a link with no value enters or leaves, nor of a whole it is part of, so no share it
// writes leaves such a link out, and the line does not say so.

/** A link not drawn as the line under the plot and the table name it: "Kept to Refund", in the host's words. */
const titleOf = (one: Unseen, at: { graph: Graph; words: AllWords }) =>
	at.words.flow.link(at.graph.nameOf(one.from), at.graph.nameOf(one.to));

/** The value of links not drawn as written; none for links with no value. */
const writtenOf = (one: Unseen, measure: Measure) =>
	one.value === undefined ? undefined : exactText(one.value.value, one.value.digits, measure);

/** What the line under the plot and the table name the links not drawn with. */
type Naming = { graph: Graph; words: AllWords };

/** How a link's reason not to be drawn is named in every kind: a missing value is one with none. */
const WHY: Record<Why, Reason> = { missing: "none", below: "below", zero: "zero" };

/** The links and nodes not drawn, each by why, as the line under the plot names them. */
function footThings(at: Naming): UnseenThing[] {
	const links = at.graph.unseen.map((one) => ({
		key: one.key,
		label: titleOf(one, at),
		why: WHY[one.why],
	}));
	const nodes = at.graph.unlinked.map((node) => ({
		key: node.key,
		label: node.label,
		why: "paths" as const,
	}));
	return [...links, ...nodes];
}

/** How many lines the line under the plot takes at a width: two where one name a reason fits only on two (`unseenLines`). */
export const footLines = (at: Naming & { env: Env }) =>
	unseenLines(footThings(at), { width: at.env.width, env: at.env, shared: false });

/**
 * The line under the plot that names the links and nodes not drawn, by why, on as many lines as
 * the layout gave it room for; nothing when there is no room for it.
 */
export function footNodes(
	at: Naming & { foot: number | undefined; lines: number; env: Env },
): SceneNode[] {
	const { foot } = at;
	if (foot === undefined) return [];
	return unseenLine(footThings(at), {
		y: foot,
		width: at.env.width,
		env: at.env,
		shared: false,
		lines: at.lines,
	});
}

/**
 * Each link not drawn as a row of the reader's table, in the order of its two nodes, and then
 * each node no link has, in the order listed: a link's value where it has one, written when the
 * row is first read (`lazyRow`), and why it has no mark where a share would be.
 */
export function unseenRows(at: Naming & { measure: Measure; percent: Percent }): UnseenRow[] {
	const { words } = at;
	const links = at.graph.unseen.map((one) =>
		lazyRow({ key: one.key, title: titleOf(one, at) }, () => {
			const value = writtenOf(one, at.measure);
			const why = { missing: words.unvalued, below: words.belowZero, zero: at.percent(0) }[one.why];
			return [
				...(value === undefined ? [] : [{ key: "value", value }]),
				{ key: "share", value: why },
			];
		}),
	);
	const nodes = at.graph.unlinked.map((node) => ({
		key: node.key,
		title: node.label,
		items: [{ key: "share", value: words.pathless }],
	}));
	return [...links, ...nodes];
}

/**
 * The columns the rows of what is not drawn have a value in, known without writing one: a link's
 * value where any has one, and why where its share would be.
 */
export function unseenKeys(graph: Graph): string[] {
	if (graph.unseen.length === 0 && graph.unlinked.length === 0) return [];
	return graph.unseen.some((one) => one.value !== undefined) ? ["value", "share"] : ["share"];
}

/**
 * The summary's sentences of what is not drawn, by why, the first few named and the rest
 * counted: each link by its two nodes' names, with no value, below zero with its value, and of
 * zero; then the nodes no link has.
 */
export function unseenSaid(graph: Graph, measure: Measure): (string | undefined)[] {
	const name = (one: Unseen) => `${graph.nameOf(one.from)} to ${graph.nameOf(one.to)}`;
	const said = (opening: string, why: Why, each = name) => {
		const list = graph.unseen.filter((one) => one.why === why);
		return list.length === 0 ? undefined : `${opening}: ${firstFew(list, each)}`;
	};
	const valued = (one: Unseen) =>
		[name(one), writtenOf(one, measure)].filter((part) => part !== undefined).join(", ");
	const { unlinked } = graph;
	return [
		said(whySaid("none"), "missing"),
		said(whySaid("below"), "below", valued),
		said(whySaid("zero"), "zero"),
		unlinked.length === 0
			? undefined
			: `${whySaid("paths")}: ${firstFew(unlinked, (node) => node.label)}`,
	];
}
