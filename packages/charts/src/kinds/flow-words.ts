import { exactText } from "../data/digits";
import { type Percent, topAsWritten } from "../data/format";
import { addUp } from "../data/sum";
import type { Measure } from "../data/types";
import { counted, noValue, shownOf, summary } from "../describe";
import type { Box, HoverItem, HoverStop } from "../scene/types";
import type { Cleaned } from "./flow-data";
import { type Amount, type Graph, type GraphNode, shareBy } from "./flow-graph";
import { labelBoxes } from "./flow-labels";
import { NODE } from "./flow-layout";
import { colorOf, type FlowAt, ribbonOutline } from "./flow-marks";
import type { Placed, Ribbon } from "./flow-place";

// What a flow says: the summary for a reader who cannot see it, and what a pointer finds on a
// node or a ribbon. The summary speaks of the whole flow from the same numbers as the picture,
// whatever had room: where it starts, where it ends, its largest path, and what was not drawn.

/** A share of a whole, written; none when there is no whole. */
const shareText = (part: Amount, whole: Amount, percent: Percent) => {
	const share = shareBy(part, whole);
	return share === null ? undefined : percent(share);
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
	const whole = {
		value: addUp(parents, (parent) => parent.value),
		size: addUp(parents, (parent) => parent.size),
		of: parents.map((parent) => parent.value),
	};
	const into = { value: node.flowed.into, size: node.into };
	const value = shareText(into, whole, percent);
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
 * What a pointer finds on a node: its value, its share of the first stage, and of where it came
 * from. It is found on its painted bar and on its label's own box, and both light; the room
 * around a label is the ribbons'.
 */
function nodeStop(node: Placed, at: NodeAt): HoverStop {
	const { measure, percent } = at.rule;
	const words = at.rule.words.flow;
	const color = colorOf(node, at);
	const middle = middleOf(node);
	const share = shareText(node, at.whole, percent);
	return {
		key: node.key,
		...middle,
		title: node.label,
		band: barOf(node),
		...boxesOf(at.labels.get(node.key)),
		items: [
			{
				key: "value",
				label: measure.label,
				value: exactText(node.value, node.digits, measure),
				color,
				...middle,
			},
			...(share === undefined
				? []
				: [{ key: "share", label: words.ofAll, value: share, color, ...middle }]),
			...parentItem(node, at),
		],
	};
}

/** What a pointer finds on a ribbon: how much went that way, and its share of the node it left. */
function ribbonStop(
	ribbon: Ribbon,
	at: FlowAt & { outs: ReadonlyMap<string, Ribbon[]> },
): HoverStop {
	const { measure, percent } = at.rule;
	const words = at.rule.words.flow;
	const { from, to, path } = ribbon;
	const x = (from.x + NODE + to.x) / 2;
	const y = (ribbon.y0 + ribbon.y1 + ribbon.thick) / 2;
	const color = colorOf(from, at);
	const outs = (at.outs.get(from.key) ?? []).map((one) => one.path.value);
	const share = shareText(path, { value: from.flowed.out, size: from.out, of: outs }, percent);
	return {
		key: path.key,
		x,
		y,
		title: words.link(from.label, to.label),
		outline: ribbonOutline(ribbon),
		items: [
			{
				key: "value",
				label: measure.label,
				value: exactText(path.value, path.digits, measure),
				color,
				x,
				y,
			},
			...(share === undefined
				? []
				: [
						{
							key: "source",
							label: words.ofSource,
							value: share,
							aside: from.label,
							color,
							x,
							y,
						},
					]),
		],
	};
}

/** Every stop: each node, stage by stage, then each ribbon, found inside its outline. */
export function stopsOf(at: FlowAt): HoverStop[] {
	const into = Map.groupBy(at.layout.ribbons, (ribbon) => ribbon.to.key);
	const outs = Map.groupBy(at.layout.ribbons, (ribbon) => ribbon.from.key);
	const upstream = upstreamOf(at.layout.nodes, at.layout.ribbons);
	const labels = labelBoxes(at);
	return [
		...at.layout.nodes.map((node) =>
			nodeStop(node, { ...at, labels, upstream, into: into.get(node.key) ?? [] }),
		),
		...at.layout.ribbons.map((ribbon) => ribbonStop(ribbon, { ...at, outs })),
	];
}

/** What a flow's words are written with: its measure, and its percent writer. */
export type Wording = { measure: Measure; percent: Percent };

/** The most nodes a sentence names one by one; the rest are counted. */
const NAMED = 4;

/**
 * Some nodes, largest first, each with its value and its share of all: "Left, 2,700, 68%". One
 * node alone that is all of the first stage has no share worth saying.
 */
function listed(nodes: readonly GraphNode[], at: Wording & { whole: Amount }): string {
	const ranked = nodes.toSorted((a, b) => b.value - a.value || a.listed - b.listed);
	const alone = nodes.length === 1 && nodes[0]?.stage === 0;
	const said = ranked.slice(0, NAMED).map((node) => {
		const share = alone ? undefined : shareText(node, at.whole, at.percent);
		return [node.label, exactText(node.value, node.digits, at.measure), share]
			.filter((p) => p !== undefined)
			.join(", ");
	});
	const more = ranked.length > NAMED ? [counted(ranked.length - NAMED, "more", "more")] : [];
	return [...said, ...more].join("; ");
}

/** The largest path, as its value is written: none of one path alone, or when the two largest read alike. */
function largestOf(graph: Graph, at: Wording): string | undefined {
	const top = topAsWritten(graph.paths, (path) => path.value, at.measure.text);
	if (top === undefined) return undefined;
	const name = (key: string) => graph.nodes.find((node) => node.key === key)?.label ?? key;
	const share = shareText(top, graph.whole, at.percent);
	const of = share === undefined ? "" : `, ${share} of all`;
	const value = exactText(top.value, top.digits, at.measure);
	return `Largest path: ${name(top.from)} to ${name(top.to)}, ${value}${of}`;
}

/**
 * The flow in words: how many stages, nodes (and how many had room of their own) and paths it
 * was given; where it starts and where it ends, each with its share of the whole first stage;
 * its largest path; and how many links had no value, one below zero, or one of zero, and so
 * were not drawn, each by its own words.
 */
export function describeFlow(
	data: { cleaned: Cleaned; graph: Graph },
	at: Wording & { shown: number },
): string {
	const { cleaned, graph } = data;
	const told = { ...at, whole: graph.whole };
	const starts = graph.nodes.filter((node) => node.stage === 0);
	const ends = graph.nodes.filter((node) => node.out === 0);
	return summary(
		[
			`Flow of ${at.measure.label}`,
			graph.stages > 0 ? counted(graph.stages, "stage") : undefined,
			graph.nodes.length > 0 ? shownOf(graph.nodes.length, at.shown, "node") : undefined,
			counted(cleaned.given, "path"),
		],
		[
			starts.length > 0 ? `Starts: ${listed(starts, told)}` : undefined,
			ends.length > 0 ? `Ends: ${listed(ends, told)}` : undefined,
			largestOf(graph, at),
			noValue(cleaned.missing, "path"),
			cleaned.below > 0 ? `Below zero, not drawn: ${counted(cleaned.below, "path")}` : undefined,
			cleaned.zero > 0 ? `Zero: ${counted(cleaned.zero, "path")}` : undefined,
		],
	);
}
