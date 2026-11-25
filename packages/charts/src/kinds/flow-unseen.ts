import { exactText } from "../data/digits";
import type { Percent } from "../data/format";
import type { Env, Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { firstFew } from "../describe";
import { groupsLine } from "../marks/more";
import type { HoverColumn, SceneNode, UnseenRow } from "../scene/types";
import type { Unseen, Why } from "./flow-data";
import type { Graph } from "./flow-graph";

// The links a flow does not draw, and the nodes the host names that no link has, named wherever
// a reader is told of the flow: on the line under the plot, in the summary, and as rows of the
// reader's table after the stops. A link is named by the names of its two nodes and why; a node
// no path drawn reaches is named in the names of the links that reach it. The links with no
// value come first, as plain "No value": the flow writes no share of a node they enter or leave,
// nor of a whole it is part of, so no share it writes leaves them out. Then the links below zero
// or of zero, as not drawn; then the nodes no link has, as having no paths, so a misspelt key is
// seen beside the node drawn under its own key, and a fixed list of nodes may name one a period
// has no rows for.

/** A link not drawn as the line under the plot and the table name it: "Kept to Refund", in the host's words. */
const titleOf = (one: Unseen, at: { graph: Graph; words: AllWords }) =>
	at.words.flow.link(at.graph.nameOf(one.from), at.graph.nameOf(one.to));

/** The value of links not drawn as written; none for links with no value. */
const writtenOf = (one: Unseen, measure: Measure) =>
	one.value === undefined ? undefined : exactText(one.value.value, one.value.digits, measure);

/** What the line under the plot and the table name the links not drawn with. */
type Naming = { graph: Graph; words: AllWords };

/** The line under the plot that names the links and nodes not drawn; nothing when there is no room for it. */
export function footNodes(at: Naming & { foot: number | undefined; env: Env }): SceneNode[] {
	const { foot, graph, words } = at;
	if (foot === undefined) return [];
	const named = (missing: boolean): HoverColumn[] =>
		graph.unseen
			.filter((one) => (one.why === "missing") === missing)
			.map((one) => ({ key: one.key, label: titleOf(one, at) }));
	return groupsLine(
		[
			{ left: named(true), says: words.noValues },
			{ left: named(false), says: words.notDrawn },
			{ left: graph.unlinked, says: words.noPaths },
		],
		{ y: foot, width: at.env.width, env: at.env },
	);
}

/**
 * Each link not drawn as a row of the reader's table, in the order of its two nodes, and then
 * each node no link has, in the order listed: a link's value where it has one, and why it has no
 * mark where a share would be.
 */
export function unseenRows(at: Naming & { measure: Measure; percent: Percent }): UnseenRow[] {
	const { words } = at;
	const links = at.graph.unseen.map((one) => {
		const value = writtenOf(one, at.measure);
		const why = { missing: words.unvalued, below: words.belowZero, zero: at.percent(0) }[one.why];
		return {
			key: one.key,
			title: titleOf(one, at),
			items: [
				...(value === undefined ? [] : [{ key: "value", value }]),
				{ key: "share", value: why },
			],
		};
	});
	const nodes = at.graph.unlinked.map((node) => ({
		key: node.key,
		title: node.label,
		items: [{ key: "share", value: words.pathless }],
	}));
	return [...links, ...nodes];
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
		said("No value", "missing"),
		said("Below zero, not drawn", "below", valued),
		said("Zero", "zero"),
		unlinked.length === 0 ? undefined : `No paths: ${firstFew(unlinked, (node) => node.label)}`,
	];
}
