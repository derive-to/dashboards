import { exactText, type Reading, readingOf } from "../data/digits";
import { type Percent, topAsWritten } from "../data/format";
import type { Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { counted, FEW, firstFew, notWholeSaid, shownOf, summary } from "../describe";
import type { Box, HoverColumn, HoverItem, HoverStop } from "../scene/types";
import type { Cleaned } from "./flow-data";
import { type Amount, amountOf, type Graph, type GraphNode, shareIn } from "./flow-graph";
import { labelBoxes } from "./flow-labels";
import { NODE } from "./flow-layout";
import { colorOf, type FlowAt, ribbonOutline, toneOf } from "./flow-marks";
import type { Placed, Ribbon } from "./flow-place";
import { unseenSaid } from "./flow-unseen";

// What a flow says: the summary for a reader who cannot see it, what a pointer finds on a node
// or a ribbon, and the columns of the table a screen reader reads. The summary speaks of the
// whole flow from the same numbers as the picture, whatever had room: where it starts, where
// it ends, its largest path, and every link not drawn, by name and why. A node or path known
// only to be at least its value is said so, and no share is said of it, nor of a whole it is
// part of.

/** A share of a whole, written; none when it has none (`shareIn`). */
const shareText = (part: Reading & { open?: boolean }, whole: Amount, percent: Percent) => {
	const share = shareIn(part, whole);
	return share === undefined ? undefined : percent(share);
};

/** A node's or path's value as a pointer is told it: at least that, in the host's words, when a link of it had no value. */
const valueText = (
	one: Reading & { open?: boolean },
	at: { measure: Measure; words: Pick<AllWords, "atLeast"> },
) => {
	const text = exactText(one.value, one.digits, at.measure);
	return one.open === true ? at.words.atLeast(text) : text;
};

/** A node's or path's value as the summary says it: "at least 4,000" when a link of it had no value. */
const valueSaid = (one: Reading & { open?: boolean }, measure: Measure) => {
	const text = exactText(one.value, one.digits, measure);
	return one.open === true ? `at least ${text}` : text;
};

/** What a node's stop is worked out from: the ribbons into it, and what lies upstream of every node. */
type NodeAt = FlowAt & {
	into: readonly Ribbon[];
	upstream: ReadonlyMap<string, ReadonlySet<string>>;
	labels: ReadonlyMap<string, Box>;
};

/**
 * Every node upstream of each node, by key: the nodes it came from and theirs, and so on back.
 * Nodes come stage by stage and ribbons only run to a later stage, so each node's sources are
 * known before it.
 */
function upstreamOf(nodes: readonly Placed[], ribbons: readonly Ribbon[]) {
	const into = Map.groupBy(ribbons, (ribbon) => ribbon.to.key);
	const upstream = new Map<string, Set<string>>();
	for (const node of nodes) {
		const from = (into.get(node.key) ?? []).flatMap((ribbon) => [
			ribbon.from.key,
			...(upstream.get(ribbon.from.key) ?? []),
		]);
		upstream.set(node.key, new Set(from));
	}
	return upstream;
}

/**
 * A node's share of all that passed through the nodes it came from, with their names beside
 * it, largest first. Said only when none of them is upstream of another: what reached a later one has passed
 * through the earlier one too, so no sum of the two is a whole, and a pointer is told only the
 * node's share of all.
 */
function parentItem(node: Placed, at: NodeAt): HoverItem[] {
	const { percent } = at.rule;
	const words = at.rule.words.flow;
	const parents = [...new Map(at.into.map((ribbon) => [ribbon.from.key, ribbon.from])).values()];
	const nested = parents.some((one) =>
		parents.some((other) => at.upstream.get(one.key)?.has(other.key) === true),
	);
	// What came in, as a reader adds it up: the paths into it; unknown when the node is known
	// only to be at least its value.
	const into = { ...readingOf(at.into.map((ribbon) => ribbon.path)), open: node.open };
	const value = shareText(into, amountOf(parents), percent);
	if (parents.length === 0 || nested || value === undefined) return [];
	const ranked = parents.toSorted((a, b) => b.value - a.value || a.listed - b.listed);
	const aside = ranked.map((parent) => parent.label).join(", ");
	const item = { key: "source", label: words.ofSource, value, aside };
	return [{ ...item, color: colorOf(node, at), ...middleOf(node) }];
}

/** The middle of a node's bar. */
const middleOf = (node: Placed) => ({ x: node.x + NODE / 2, y: node.y + node.height / 2 });

/** A node's painted bar. */
const barOf = (node: Placed) => ({ x: node.x, y: node.y, width: NODE, height: node.height });

/** A node's label box, as the boxes a pointer finds it in beside its bar; none when it has no label. */
const boxesOf = (label: Box | undefined) => (label === undefined ? {} : { boxes: [label] });

/**
 * The columns of the table that apply to a stop: those it says. A share a flow does not say
 * there has no value to be missing: a first node has no source, a path no share of all, and no
 * share is known of a node known only to be at least its value.
 */
const appliesOf = (items: readonly HoverItem[]) => items.map((item) => item.key);

/**
 * Why a node's stop says no share in a column, as its row of the table says it: a node with no
 * path into it has no source; any other share it does not say is not known.
 */
function nodeReasons(items: readonly HoverItem[], fed: boolean, words: AllWords) {
	const says = new Set(items.map((item) => item.key));
	return {
		reasons: {
			...(says.has("share") ? {} : { share: words.notKnown }),
			...(says.has("source") ? {} : { source: fed ? words.notKnown : words.noSource }),
		},
	};
}

/**
 * The outcome a node wears the colour of, said beside its name: its own ("worse outcome"), or,
 * for a node that wears it as all its sources do, theirs ("after a worse outcome"). Green and red
 * differ by hue alone to many readers; this says which. None for a node of no outcome's colour.
 */
function outcomeNote(node: Placed, at: FlowAt): { note?: string } {
	const tone = toneOf(node, at);
	if (tone === undefined) return {};
	return { note: at.rule.words.outcome(tone, node.tone === undefined) };
}

/**
 * What a pointer finds on a node: its value, its share of the first stage, and of where it came
 * from. It is found on its painted bar and on its label's own box, and its bar lights; the room
 * around a label is the ribbons'.
 */
function nodeStop(node: Placed, at: NodeAt): HoverStop {
	const { measure, percent } = at.rule;
	const told = { measure, words: at.rule.words };
	const words = at.rule.words.flow;
	const color = colorOf(node, at);
	const middle = middleOf(node);
	const share = shareText(node, at.whole, percent);
	const items = [
		{ key: "value", label: measure.label, value: valueText(node, told), color, ...middle },
		...(share === undefined
			? []
			: [{ key: "share", label: words.ofAll, value: share, color, ...middle }]),
		...parentItem(node, at),
	];
	return {
		key: node.key,
		...middle,
		title: node.label,
		...outcomeNote(node, at),
		band: barOf(node),
		mark: barOf(node),
		...boxesOf(at.labels.get(node.key)),
		items,
		applies: appliesOf(items),
		...nodeReasons(items, at.into.length > 0, at.rule.words),
	};
}

/**
 * What a pointer finds on a ribbon: how much went that way, and its share of the node it left,
 * of all that passed through it, as the node it enters is told its share of it: so a middle stage
 * that keeps some of what enters it gives the path from it and the node it enters one number.
 */
function ribbonStop(ribbon: Ribbon, at: FlowAt): HoverStop {
	const { measure, percent } = at.rule;
	const words = at.rule.words.flow;
	const { from, to, path } = ribbon;
	const x = (from.x + NODE + to.x) / 2;
	const y = (ribbon.y0 + ribbon.y1 + ribbon.thick) / 2;
	const color = colorOf(from, at);
	// A node known only to be at least its value is no known whole.
	const share = shareText(path, amountOf([from]), percent);
	const items = [
		{
			key: "value",
			label: measure.label,
			value: valueText(path, { measure, words: at.rule.words }),
			color,
			x,
			y,
		},
		...(share === undefined
			? []
			: [{ key: "source", label: words.ofSource, value: share, aside: from.label, color, x, y }]),
	];
	return {
		key: path.key,
		x,
		y,
		title: words.link(from.label, to.label),
		outline: ribbonOutline(ribbon),
		items,
		applies: appliesOf(items),
		// A path has no share of all, which its row leaves blank; its share of its source is not
		// known when the node it leaves is known only to be at least its value.
		...(share === undefined ? { reasons: { source: at.rule.words.notKnown } } : {}),
	};
}

/** Every stop: each node, stage by stage, then each ribbon, found inside its outline. */
export function stopsOf(at: FlowAt): HoverStop[] {
	const into = Map.groupBy(at.layout.ribbons, (ribbon) => ribbon.to.key);
	const upstream = upstreamOf(at.layout.nodes, at.layout.ribbons);
	const labels = labelBoxes(at);
	return [
		...at.layout.nodes.map((node) =>
			nodeStop(node, { ...at, labels, upstream, into: into.get(node.key) ?? [] }),
		),
		...at.layout.ribbons.map((ribbon) => ribbonStop(ribbon, at)),
	];
}

/** What a flow's words are written with: its measure, and its percent writer. */
export type Wording = { measure: Measure; percent: Percent };

/** Some nodes, largest first, ties in the host's order. */
const rankedOf = (nodes: readonly GraphNode[]) =>
	nodes.toSorted((a, b) => b.value - a.value || a.listed - b.listed);

/**
 * Some nodes, ranked, each with its value and its share of all: "Left, 2,700, 68%"; the first
 * few, the rest counted. One node alone that is all of the first stage has no share worth
 * saying; one known only to be at least its value is said so, with none.
 */
function listed(ranked: readonly GraphNode[], at: Wording & { whole: Amount }): string {
	const alone = ranked.length === 1 && ranked[0]?.stage === 0;
	const said = (node: GraphNode) => {
		const share = alone ? undefined : shareText(node, at.whole, at.percent);
		return [node.label, valueSaid(node, at.measure), share]
			.filter((p) => p !== undefined)
			.join(", ");
	};
	return firstFew(ranked, said, { parted: "; " });
}

/** The largest path, as its value is written: none of one path alone, or when the two largest read alike. */
function largestOf(graph: Graph, at: Wording): string | undefined {
	const top = topAsWritten(graph.paths, (path) => path.value, at.measure.text);
	if (top === undefined) return undefined;
	const share = shareText(top, graph.whole, at.percent);
	const of = share === undefined ? "" : `, ${share} of all`;
	const value = valueSaid(top, at.measure);
	return `Largest path: ${graph.nameOf(top.from)} to ${graph.nameOf(top.to)}, ${value}${of}`;
}

/**
 * Every node known only to be at least its value that the starts and ends do not name, stage by
 * stage, each with it: "Known only in part: Kept, at least 1,300". So every such node is said
 * as at least its value once: a middle node, and a start or an end past the few those name. The
 * first few are named here and the rest counted.
 */
function openSaid(
	graph: Graph,
	at: { measure: Measure; named: ReadonlySet<GraphNode> },
): string | undefined {
	const open = graph.nodes
		.filter((node) => node.open && !at.named.has(node))
		.toSorted((a, b) => a.stage - b.stage || a.listed - b.listed);
	if (open.length === 0) return undefined;
	const said = (node: GraphNode) => `${node.label}, ${valueSaid(node, at.measure)}`;
	return `Known only in part: ${firstFew(open, said, { parted: "; " })}`;
}

/**
 * The flow in words: how many stages, nodes (and how many had room of their own) and paths it
 * was given; where it starts and where it ends, each with its share of the whole first stage;
 * its largest path; every node known only to be at least its value not named so already; and
 * the links with no value, below zero, or of zero, which were not drawn, each by the names of
 * its two nodes, under its own words. A measure whose values do not add up has no path to draw,
 * and says so.
 */
export function describeFlow(
	data: { cleaned: Cleaned; graph: Graph },
	at: Wording & { shown: number; adds: boolean },
): string {
	const { cleaned, graph } = data;
	const told = { ...at, whole: graph.whole };
	const starts = rankedOf(graph.nodes.filter((node) => node.stage === 0));
	// An end is a node no path leaves, by value: a path too small for any size beside the
	// largest still leaves its node.
	const ends = rankedOf(graph.nodes.filter((node) => node.flowed.out === 0));
	const named = new Set([...starts.slice(0, FEW), ...ends.slice(0, FEW)]);
	const opening = [
		`Flow of ${at.measure.label}`,
		graph.stages > 0 ? counted(graph.stages, "stage") : undefined,
		graph.nodes.length > 0 ? shownOf(graph.nodes.length, at.shown, "node") : undefined,
		counted(cleaned.given, "path"),
	];
	if (!at.adds) return summary(opening, [notWholeSaid("path")]);
	return summary(opening, [
		starts.length > 0 ? `Starts: ${listed(starts, told)}` : undefined,
		ends.length > 0 ? `Ends: ${listed(ends, told)}` : undefined,
		largestOf(graph, at),
		openSaid(graph, { measure: at.measure, named }),
		...unseenSaid(graph, at.measure),
	]);
}

/**
 * The columns of a flow's table, each where a stop or a row of a link not drawn has a value in
 * it (`keys`): a node's or path's value, its share of all, and of its source.
 */
export function columnsOf(
	keys: ReadonlySet<string>,
	at: { measure: Measure; words: AllWords },
): HoverColumn[] {
	return [
		{ key: "value", label: at.measure.label },
		{ key: "share", label: at.words.flow.ofAll },
		{ key: "source", label: at.words.flow.ofSource },
	].filter((column) => keys.has(column.key));
}
